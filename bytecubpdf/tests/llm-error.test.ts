import test from 'node:test'
import assert from 'node:assert/strict'
import { APIError } from 'openai'
import { formatLlmErrorMessage } from '../src/renderer/llm/core/LlmError.ts'

function openRouterError(status: number, provider: string, raw: string, message = 'Provider returned error') {
    return new APIError(status, {
        message,
        code: status,
        metadata: {
            provider_name: provider,
            raw
        }
    }, undefined, { 'x-request-id': 'test-request' })
}

test('extracts the upstream error message hidden in OpenRouter metadata.raw', () => {
    const error = openRouterError(
        400,
        'Google',
        JSON.stringify({
            error: {
                message: 'The model does not support tool use.',
                type: 'invalid_request_error',
                code: '400'
            }
        })
    )

    assert.equal(
        formatLlmErrorMessage(error),
        'The model does not support tool use. (HTTP 400, provider: Google)'
    )
})

test('keeps standard OpenAI error text without duplicating it', () => {
    const error = new APIError(
        401,
        { message: 'Incorrect API key provided', type: 'invalid_request_error', code: 'invalid_api_key' },
        undefined,
        { 'x-request-id': 'test-request' }
    )

    assert.equal(formatLlmErrorMessage(error), '401 Incorrect API key provided')
})

test('uses the provider detail from a streaming OpenRouter error without a status field', () => {
    const error = new APIError(
        undefined,
        {
            message: 'Provider returned error',
            code: 429,
            metadata: {
                provider_name: 'OpenRouter',
                raw: JSON.stringify({ error: { message: 'Rate limit exceeded: free-models-per-day' } })
            }
        },
        undefined,
        { 'x-request-id': 'test-request' }
    )

    assert.equal(
        formatLlmErrorMessage(error),
        'Rate limit exceeded: free-models-per-day (HTTP 429, provider: OpenRouter)'
    )
})

test('redacts key-like values from upstream error details', () => {
    const error = openRouterError(
        401,
        'OpenRouter',
        JSON.stringify({ error: { message: 'Invalid API key sk-or-v1-abcdefghijklmnop' } })
    )

    assert.equal(
        formatLlmErrorMessage(error),
        'Invalid API key [REDACTED] (HTTP 401, provider: OpenRouter)'
    )
})
