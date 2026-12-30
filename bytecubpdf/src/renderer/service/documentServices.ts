import type {
  DocumentServiceId,
  DocumentServicesSettings,
  SaveDocumentServiceInput,
} from '@/shared/documentServices'

function requireDocumentServiceApi() {
  const api = window.electronAPI
  if (!api?.getDocumentServices || !api?.saveDocumentService) {
    throw new Error('document_service_api_unavailable')
  }
  return api
}

export async function getDocumentServicesSettings(): Promise<DocumentServicesSettings> {
  return requireDocumentServiceApi().getDocumentServices()
}

export async function saveDocumentServiceSettings(
  serviceId: DocumentServiceId,
  input: SaveDocumentServiceInput,
): Promise<DocumentServicesSettings> {
  return requireDocumentServiceApi().saveDocumentService(serviceId, input)
}
