<template>
  <div class="read-assistant">
    <div class="assistant-header">
      <span class="assistant-title">{{ t('reading.assistant.title') }}</span>
      <span class="assistant-hint">{{ t('reading.assistant.citationHint') }}</span>
    </div>
    <div ref="scrollRef" class="assistant-body">
      <n-empty v-if="messages.length === 0" :description="t('reading.assistant.empty')" size="small" style="margin-top: 48px" />
      <div v-for="(msg, i) in messages" :key="i" class="msg" :class="msg.role">
        <div v-if="msg.role === 'user'" class="msg-user">{{ msg.text }}</div>
        <div v-else class="msg-ai">
          <template v-for="(seg, si) in segmentsOf(msg)" :key="si">
            <n-button v-if="seg.type === 'cite'" size="tiny" type="primary" tertiary class="cite-chip"
              @click="emit('cite', seg.page)">
              {{ t('reading.reader.pageBadge', { n: seg.page }) }}
            </n-button>
            <span v-else class="msg-text">{{ seg.text }}</span>
          </template>
        </div>
      </div>
      <n-spin v-if="streaming" size="small" style="margin-top: 8px" />
    </div>
    <div class="assistant-input">
      <n-input v-model:value="input" type="textarea" size="small" :autosize="{ minRows: 2, maxRows: 5 }"
        :placeholder="t('reading.assistant.placeholder')" :disabled="streaming" @keydown="handleKeydown" />
      <div class="input-actions">
        <n-button v-if="streaming" size="tiny" type="error" @click="stop">{{ t('reading.assistant.stop') }}</n-button>
        <n-button v-else size="tiny" type="primary" :disabled="!input.trim()" @click="sendInput()">
          {{ t('reading.assistant.title') === '精读助教' ? '发送' : 'Send' }}
        </n-button>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'ReadAssistant' })

import { ref, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { NInput, NButton, NEmpty, NSpin } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { ChatService } from '@/renderer/service/chat/ChatService'
import { LlmMessageList } from '@/renderer/llm/model/LlmRequestModel'
import { ChatRole } from '@/renderer/model/chat/ChatConfig'

interface ChatMsg { role: 'user' | 'assistant'; text: string }
interface Segment { type: 'text' | 'cite'; text: string; page: number }

const props = defineProps<{
  platformId: string
  modelId: string
  totalPages: number
  buildContext: () => string
}>()

const emit = defineEmits<{ (e: 'cite', page: number): void }>()

const { t } = useI18n()
const chatService = new ChatService()
const messages = ref<ChatMsg[]>([])
const input = ref('')
const streaming = ref(false)
const scrollRef = ref<HTMLElement | null>(null)
const controller = ref<AbortController | null>(null)

const CITE_RE = /【p\.(\d+)】/g

const segmentsOf = (msg: ChatMsg): Segment[] => {
  const out: Segment[] = []
  let last = 0
  for (const match of msg.text.matchAll(CITE_RE)) {
    const idx = match.index ?? 0
    if (idx > last) out.push({ type: 'text', text: msg.text.slice(last, idx), page: 0 })
    const page = Number(match[1])
    out.push({ type: 'cite', text: '', page: page > 0 && page <= props.totalPages ? page : 0 })
    last = idx + match[0].length
  }
  if (last < msg.text.length) out.push({ type: 'text', text: msg.text.slice(last), page: 0 })
  return out.filter(seg => seg.type === 'cite' ? seg.page > 0 : seg.text.length > 0)
}

const scrollToBottom = () => {
  void nextTick(() => { scrollRef.value?.scrollTo({ top: scrollRef.value.scrollHeight }) })
}

const ask = async (question: string, selectedText?: string, mode?: string) => {
  if (streaming.value) return
  if (!props.platformId || !props.modelId) {
    window.dispatchEvent(new CustomEvent('read-assistant-need-model'))
    return
  }
  const MODE_PROMPTS: Record<string, string> = {
    explain: '请解释下面这段原文的含义，必要时结合上下文：',
    translate: '请把下面这段原文翻译成中文，保留术语准确性：',
    role: '请说明下面这段文字在论文中的作用（它属于论证的哪个环节）：',
    example: '请针对下面这段原文举一个直观的例子帮助理解，并标明这是 AI 补充的类比、不是论文内容：',
  }
  const userText = selectedText
    ? `${MODE_PROMPTS[mode ?? 'explain'] ?? ''}\n"""${selectedText}"""\n\n${question}`
    : question
  messages.value.push({ role: 'user', text: userText })
  const answer = { role: 'assistant' as const, text: '' }
  messages.value.push(answer)
  streaming.value = true
  scrollToBottom()
  controller.value = new AbortController()
  try {
    const list = LlmMessageList.fromJsonArray([
      { role: ChatRole.SYSTEM, content: buildSystemPrompt() },
      { role: ChatRole.USER, content: `${props.buildContext()}\n\n我的问题：${userText}` },
    ])
    const stream = chatService.stream(props.platformId, props.modelId, 0.3, 4096, list, controller.value.signal, false)
    for await (const chunk of stream) {
      answer.text += chunk?.getContent?.() || ''
      scrollToBottom()
    }
  } catch (error) {
    const aborted = (error as Error)?.name === 'AbortError' || String((error as Error)?.message ?? '').includes('aborted')
    if (!aborted) answer.text += `\n\n[${t('errors.common')}: ${(error as Error)?.message ?? ''}]`
  } finally {
    streaming.value = false
    controller.value = null
    scrollToBottom()
  }
}

const buildSystemPrompt = (): string => {
  return [
    '你是论文精读助教，只依据用户提供的论文片段回答问题。',
    '引用原文结论时，在该句末尾标注【p.N】，N 为该内容所在 PDF 页码（从 1 开始；片段标注中会给出每段对应的 p.N）。',
    '论文片段中没有的信息必须回答「论文未报告」，不要编造页码或结论。',
    '回答使用中文，简洁分点。',
  ].join('\n')
}

const sendInput = () => {
  const text = input.value.trim()
  if (!text) return
  input.value = ''
  void ask(text)
}

const stop = () => {
  controller.value?.abort()
  streaming.value = false
}

const handleKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    sendInput()
  }
}

// 划词工具条 → 工作台转发到此组件
const handleExternalAsk = (event: Event) => {
  const detail = (event as CustomEvent<{ text: string; mode?: string }>).detail
  if (detail?.text) void ask('', detail.text, detail.mode)
}

const handleNeedModel = () => {
  window.dispatchEvent(new CustomEvent('read-assistant-need-model'))
}

onMounted(() => {
  window.addEventListener('read-assistant-ask', handleExternalAsk)
})
onBeforeUnmount(() => {
  window.removeEventListener('read-assistant-ask', handleExternalAsk)
  controller.value?.abort()
})

defineExpose({ ask })
</script>

<style scoped>
.read-assistant { height: 100%; display: flex; flex-direction: column; background: #fafbfa; border-left: 1px solid #e5eae7; }
.assistant-header { padding: 10px 12px 6px; display: flex; flex-direction: column; gap: 2px; }
.assistant-title { font-size: 14px; font-weight: 600; color: #24312a; }
.assistant-hint { font-size: 11px; color: #8b9690; }
.assistant-body { flex: 1; overflow-y: auto; padding: 8px 12px; }
.msg { margin-bottom: 12px; }
.msg-user { background: #e7f3ea; border-radius: 8px; padding: 8px 10px; font-size: 13px; white-space: pre-wrap; color: #24312a; }
.msg-ai { background: #fff; border: 1px solid #e3e9e5; border-radius: 8px; padding: 8px 10px; font-size: 13px; line-height: 1.7; }
.msg-text { white-space: pre-wrap; }
.cite-chip { margin: 0 3px; }
.assistant-input { padding: 10px 12px 12px; border-top: 1px solid #e5eae7; }
.input-actions { display: flex; justify-content: flex-end; margin-top: 6px; }
</style>
