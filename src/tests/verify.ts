
import { getPrompt } from '../functions/processImageWorker';
import { CONFIG } from '../config/constants';
import * as assert from 'assert';

function testPromptLogic() {
    console.log("Testing Prompt Logic...");

    // Test 1: Style Original - should only have util prompts
    const styleIdOriginal = 'style-original';
    const utilIds = ['util-car-wash', 'util-wheel-turn'];
    const expectedUtilPrompt = CONFIG.utilities.find(u => u.id === 'util-car-wash')?.prompt + ' ' + CONFIG.utilities.find(u => u.id === 'util-wheel-turn')?.prompt;

    const prompt1 = getPrompt(styleIdOriginal, utilIds);
    console.log(`Test 1 (Original): ${prompt1}`);
    assert.strictEqual(prompt1, expectedUtilPrompt.trim(), 'Test 1 Failed: Original style should only have util prompts');

    // Test 2: Other Style - should have base prompt + util prompts
    const styleIdOther = 'style-white-background';
    const basePrompt = CONFIG.styles.find(s => s.id === styleIdOther)?.prompt;
    const prompt2 = getPrompt(styleIdOther, utilIds);
    console.log(`Test 2 (Other): ${prompt2}`);

    const expected2 = `${basePrompt} ${expectedUtilPrompt}`.trim();
    assert.strictEqual(prompt2, expected2, 'Test 2 Failed: Should combine base and util prompts');

    // Test 3: No Utils
    const prompt3 = getPrompt(styleIdOther, []);
    console.log(`Test 3 (No Utils): ${prompt3}`);
    assert.strictEqual(prompt3, basePrompt?.trim(), 'Test 3 Failed: Should only have base prompt');

    // Test 4: Original + No Utils
    const prompt4 = getPrompt(styleIdOriginal, []);
    console.log(`Test 4 (Original + No Utils): "${prompt4}"`);
    assert.strictEqual(prompt4, '', 'Test 4 Failed: Should be empty');

    console.log("All Prompt Logic Tests Passed!");
}

async function main() {
    try {
        testPromptLogic();
    } catch (e) {
        console.error(e);
        process.exit(1);
    }
}

main();
