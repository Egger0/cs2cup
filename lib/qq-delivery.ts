export interface QqGroupMessageReceipt {
  messageId: string | null
  timestamp: string | null
}

export interface QqGroupDelivery {
  sendGroupMessage(group: string, content: string): Promise<QqGroupMessageReceipt>
  sendGroupImage(group: string, imageUrl: string): Promise<QqGroupMessageReceipt>
  sendGroupMessageWithImage(
    group: string,
    content: string,
    imageUrl: string,
  ): Promise<QqGroupMessageReceipt>
  sendGroupMessageWithImageBytes(
    group: string,
    content: string,
    imageBytes: ArrayBuffer | Uint8Array,
  ): Promise<QqGroupMessageReceipt>
}

export interface QqDeliveryBinding extends QqGroupDelivery {
  fetch(request: Request): Promise<Response>
}
