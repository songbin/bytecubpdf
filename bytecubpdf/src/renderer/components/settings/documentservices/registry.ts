import type { Component } from 'vue'
import type { DocumentServiceId } from '@/shared/documentServices'
import MineruServiceCard from './MineruServiceCard.vue'

/**
 * Built-in document service integrations in display order.
 * To add another provider: register its id in shared/documentServices.ts,
 * add validation there, then append its settings card here.
 */
export interface DocumentServiceRegistryEntry {
  id: DocumentServiceId
  component: Component
}

export const DOCUMENT_SERVICE_REGISTRY: DocumentServiceRegistryEntry[] = [
  { id: 'mineru', component: MineruServiceCard },
]
