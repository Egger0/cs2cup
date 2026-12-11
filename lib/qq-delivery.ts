export interface QqGroupMessageReceipt {
  messageId: string | null
  timestamp: string | null
}

export interface QqGroupDelivery {
  sendGroupMessage(group: string, content: string): Promise<QqGroupMessageReceipt>
}

export interface QqDeliveryBinding extends QqGroupDelivery {
  fetch(request: Request): Promise<Response>
  syncCommandPanel(): Promise<{ ok: true } | { ok: false; error: string }>
}
