import { formatPhoneForWhatsApp } from '../utils/dubaiTime';

export interface SendWhatsAppRequest {
  to: string;
  message: string;
  defaultCountryCode?: string;
  phoneNumberId?: string;
  accessToken?: string;
  useTemplate?: boolean;
  templateName?: string;
  languageCode?: string;
}

export interface SendWhatsAppResult {
  success: boolean;
  missingCredentials?: boolean;
  deliveryMethod?: 'whatsapp_cloud_api' | 'whatsapp_web_fallback';
  phoneDigits?: string;
  apiMessageId?: string;
  waMeUrl: string;
  message: string;
  errorCode?: number;
}

export interface WhatsAppTestResult {
  success: boolean;
  displayPhoneNumber?: string;
  verifiedName?: string;
  qualityRating?: string;
  message: string;
}

export function buildWaMeUrl(phone: string, message: string, defaultCountryCode = '971'): string {
  const digits = formatPhoneForWhatsApp(phone, defaultCountryCode);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message || '')}`;
}

export async function sendWhatsAppViaApi(payload: SendWhatsAppRequest): Promise<SendWhatsAppResult> {
  const fallbackWaUrl = buildWaMeUrl(payload.to, payload.message, payload.defaultCountryCode || '971');

  try {
    const res = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        success: false,
        missingCredentials: true,
        waMeUrl: fallbackWaUrl,
        message: 'WhatsApp API backend route unavailable; use WhatsApp Web link.',
      };
    }

    const data = await res.json();
    return {
      success: Boolean(data.success),
      missingCredentials: Boolean(data.missingCredentials),
      deliveryMethod: data.deliveryMethod,
      phoneDigits: data.phoneDigits,
      apiMessageId: data.apiMessageId,
      waMeUrl: data.waMeUrl || fallbackWaUrl,
      message: data.message || (data.success ? 'WhatsApp sent.' : 'Failed to send WhatsApp message.'),
      errorCode: data.errorCode,
    };
  } catch (err: any) {
    return {
      success: false,
      waMeUrl: fallbackWaUrl,
      message: err?.message || 'Network error while calling WhatsApp API.',
    };
  }
}

export async function testWhatsAppApiConnection(params: {
  phoneNumberId?: string;
  accessToken?: string;
  apiVersion?: string;
}): Promise<WhatsAppTestResult> {
  try {
    const res = await fetch('/api/whatsapp/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    return {
      success: Boolean(data.success),
      displayPhoneNumber: data.displayPhoneNumber,
      verifiedName: data.verifiedName,
      qualityRating: data.qualityRating,
      message: data.message || (data.success ? 'WhatsApp API connected!' : 'Connection test failed.'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error testing WhatsApp Cloud API.',
    };
  }
}
