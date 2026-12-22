import test from 'node:test'
import assert from 'node:assert/strict'
import { getCheckModels, resolveCheckModel } from '../src/renderer/model/settings/ModelCheck.ts'

const models = [
    { id: 'vision-1', name: 'Vision', types: ['vision'] as const },
    { id: 'text-1', name: 'Text 1', types: ['text'] as const },
    { id: 'multi-1', name: 'Multi', types: ['multi'] as const },
    { id: 'text-2', name: 'Text 2', types: ['text'] as const }
]

test('lists text and multimodal models for the connection test dialog', () => {
    assert.deepEqual(
        getCheckModels([...models]).map(model => model.id),
        ['text-1', 'multi-1', 'text-2']
    )
})

test('uses the selected model instead of the first model on the platform', () => {
    const selected = resolveCheckModel(models, 'text-2')
    assert.equal(selected.id, 'text-2')
})

test('rejects a selected model that is not in the platform model list', () => {
    assert.throws(
        () => resolveCheckModel(models, 'deleted-model'),
        /Model not found/
    )
})
