import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFunctions } from 'firebase-admin/functions';
import { db } from '../firebase';
import { CONFIG } from '../config/constants';
import { BatchRequest, ImageItem, BatchDocument } from '../types';
import * as admin from 'firebase-admin';

// Using Gen 2 onCall
export const createBatch = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'User must be authenticated.');
  }

  const data = request.data as BatchRequest;
  const { styleId, utilIds, images } = data;

  // Validation
  const validStyle = CONFIG.styles.some((s) => s.id === styleId);
  if (!validStyle) {
    throw new HttpsError('invalid-argument', 'Invalid styleId provided.');
  }

  const validUtils = utilIds.every((uid) => CONFIG.utilities.some((u) => u.id === uid));
  if (!validUtils) {
    throw new HttpsError('invalid-argument', 'Invalid utilIds provided.');
  }

  if (!images || !Array.isArray(images) || images.length === 0) {
    throw new HttpsError('invalid-argument', 'Images array is required and must not be empty.');
  }

  const userId = request.auth.uid;
  const batchId = db.collection('batches').doc().id;
  const batchRef = db.collection('batches').doc(batchId);

  const imagesMap: { [key: string]: ImageItem } = {};
  images.forEach((img) => {
    imagesMap[img.imageId] = {
      id: img.imageId,
      originalUrl: img.imageUrl,
      status: 'PENDING',
    };
  });

  const batchDoc: BatchDocument = {
    id: batchId,
    userId,
    styleId,
    utilIds,
    status: 'PENDING',
    images: imagesMap,
    stats: {
      total: images.length,
      processed: 0,
      failed: 0,
    },
    createdAt: admin.firestore.Timestamp.now(),
    updatedAt: admin.firestore.Timestamp.now(),
  };

  await batchRef.set(batchDoc);

  // Enqueue tasks using Firebase Admin SDK for Cloud Tasks
  // We assume the worker is named 'processImageWorker' and located in the same project/location
  const queue = getFunctions().taskQueue('processImageWorker');

  const taskPromises = images.map(async (img) => {
    const payload = {
      batchId,
      imageId: img.imageId,
      imageUrl: img.imageUrl,
      userId,
      config: {
        styleId,
        utilIds,
      },
    };

    await queue.enqueue(payload);
  });

  await Promise.all(taskPromises);

  return { batchId };
});
