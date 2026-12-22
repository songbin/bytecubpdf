import type { SettingLLMModel } from './SettingLLM'

type CheckModelLike = {
    id: string
    types?: ReadonlyArray<SettingLLMModel['types'][number]>
}

export function getCheckModels<T extends CheckModelLike>(models: readonly T[]): T[] {
    return (models ?? []).filter(model =>
        Array.isArray(model.types)
        && (model.types.includes('text') || model.types.includes('multi'))
    )
}

export function resolveCheckModel<T extends Pick<SettingLLMModel, 'id'>>(
    models: readonly T[],
    modelId?: string
): T {
    const model = modelId
        ? models.find(item => item.id === modelId)
        : models[0]
    if (!model) {
        throw new Error('Model not found')
    }
    return model
}
