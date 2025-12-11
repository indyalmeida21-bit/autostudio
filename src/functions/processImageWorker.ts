import { onTaskDispatched } from 'firebase-functions/v2/tasks';
import { db, storage } from '../firebase';
import { CONFIG } from '../config/constants';
import { ImageProcessingTaskPayload, BatchDocument } from '../types';
import * as admin from 'firebase-admin';

// Mock GenAI function
const callGenAI = async (image: Buffer, prompt: string): Promise<Buffer> => {
  // Simulate 5-second delay
  await new Promise((resolve) => setTimeout(resolve, 5000));
  // Return dummy buffer
  return Buffer.from('mock-processed-image-data');
};

export const getPrompt = (styleId: string, utilIds: string[]): string => {
  const styleConfig = CONFIG.styles.find(s => s.id === styleId);
  const utilConfigs = CONFIG.utilities.filter(u => utilIds.includes(u.id));

  let basePrompt = styleConfig?.prompt || '';
  if (styleId === 'style-original') {
    basePrompt = '';
  }

  const utilPrompts = utilConfigs.map(u => u.prompt).join(' ');

  // Concatenate
  let finalPrompt = `${basePrompt} ${utilPrompts}`.trim();

  // Override: If styleId === 'style-original', ensure only utility prompts are used.
  if (styleId === 'style-original') {
      finalPrompt = utilPrompts.trim();
  }

  return finalPrompt;
};

// Using Gen 2 Task Queue Handler
export const processImageWorker = onTaskDispatched(
    {
      retryConfig: {
        maxAttempts: 3,
        minBackoffSeconds: 60,
      },
      rateLimits: {
        maxConcurrentDispatches: 6,
      },
    },
    async (req) => {
    const payload = req.data as ImageProcessingTaskPayload;
    const { batchId, imageId, imageUrl, userId, config } = payload;
    const { styleId, utilIds } = config;

    // Validation
    if (!batchId || !imageId || !imageUrl || !userId || !config) {
         console.error('Invalid payload:', payload);
         return; // Task will be marked as successful to prevent infinite retries if payload is invalid
    }

    try {
        // 1. Construct Prompt
        const prompt = getPrompt(styleId, utilIds);

        // 2. Fetch original image (mocking fetch)
        const imageBuffer = Buffer.from('mock-original-image');

        // 3. Call GenAI
        const processedBuffer = await callGenAI(imageBuffer, prompt);

        // 4. Upload to Storage
        const bucket = storage.bucket();
        const destination = `processed/${userId}/${batchId}/${imageId}.jpg`;
        const file = bucket.file(destination);

        // Removed public: true for security
        await file.save(processedBuffer, {
          contentType: 'image/jpeg',
          metadata: {
             metadata: {
                 batchId,
                 imageId
             }
          }
        });

        // Construct GS URI or Signed URL.
        // For internal use or client SDK consumption, GS URI is best.
        // But "processedUrl" usually implies an HTTP URL.
        // However, making it public violates security.
        // We will store the gs:// path which the client can use with Firebase Storage SDK to get a download URL.
        const processedUrl = `gs://${bucket.name}/${destination}`;

        // 5. State Update (Transaction)
        const batchRef = db.collection('batches').doc(batchId);

        await db.runTransaction(async (transaction) => {
            const doc = await transaction.get(batchRef);
            if (!doc.exists) {
                throw new Error('Batch does not exist');
            }

            const batchData = doc.data() as BatchDocument;
            const images = batchData.images;

            // Update image status
            if (images[imageId]) {
                images[imageId].status = 'COMPLETED';
                images[imageId].processedUrl = processedUrl;
            }

            // We increment 'processed' for every completion (success or fail handled in catch)
            // const newProcessedCount = batchData.stats.processed + 1;

            // Check totals.
            // Note: In Firestore, FieldValue.increment is write-only in transaction if you don't read the new value.
            // But here we read 'processed' from doc.data() (the old value) and check `old + 1`.
            // However, concurrent transactions might be tricky.
            // The transaction ensures we work on consistent data. If doc changes, transaction retries.
            // So logic `if (batchData.stats.processed + 1 === batchData.stats.total)` is correct inside transaction.

            const updates: any = {
                [`images.${imageId}`]: images[imageId],
                'stats.processed': admin.firestore.FieldValue.increment(1),
                'updatedAt': admin.firestore.FieldValue.serverTimestamp()
            };

            if (batchData.stats.processed + 1 >= batchData.stats.total) {
                // Check if any failures recorded previously
                 if (batchData.stats.failed > 0) {
                     updates['status'] = 'PARTIAL_ERROR';
                } else {
                     updates['status'] = 'COMPLETED';
                }
            }

            transaction.update(batchRef, updates);
        });

    } catch (error) {
        console.error('Error processing image:', error);

        // Handle Error State
        try {
            const batchRef = db.collection('batches').doc(batchId);
            await db.runTransaction(async (transaction) => {
                const doc = await transaction.get(batchRef);
                if (!doc.exists) return;

                const batchData = doc.data() as BatchDocument;
                const images = batchData.images;

                if (images[imageId]) {
                    images[imageId].status = 'ERROR';
                    images[imageId].error = (error as Error).message;
                }

                const updates: any = {
                    [`images.${imageId}`]: images[imageId],
                    'stats.processed': admin.firestore.FieldValue.increment(1),
                    'stats.failed': admin.firestore.FieldValue.increment(1),
                    'updatedAt': admin.firestore.FieldValue.serverTimestamp()
                };

                if (batchData.stats.processed + 1 >= batchData.stats.total) {
                     updates['status'] = 'PARTIAL_ERROR'; // Or COMPLETED if strictly following prompt instructions to just set to completed.
                }

                transaction.update(batchRef, updates);
            });
        } catch (dbError) {
            console.error('Error updating batch status on failure:', dbError);
        }

        // We do not rethrow error here to avoid retrying the task endlessly if it's a logical error or persistent issue.
        // However, for transient errors, we might want to retry.
        // But since we updated the status to ERROR in Firestore, we consider this "Handled".
    }
});
