import { formatPhoneForWhatsApp } from '../utils/dubaiTime';

export interface SendWhatsAppRequest {
  to: string;
  message: string;
  defaultCountryCode?: string;
  phoneNumberId?: string;
  accessToken?: string;
  apiVersion?: string;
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

/**
 * Safely parses a Fetch Response as JSON without throwing `Unexpected token '<'` when HTML is returned.
 */
async function safeParseJsonResponse(res: Response): Promise<{ okJson: boolean; data: any; rawText: string }> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return { okJson: false, data: null, rawText: '' };
  }

  const trimmed = rawText.trim();
  const looksLikeHtml = trimmed.startsWith('<!') || trimmed.startsWith('<html') || trimmed.startsWith('<');
  if (looksLikeHtml || (!contentType.includes('application/json') && !trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return { okJson: false, data: null, rawText };
  }

  try {
    const data = JSON.parse(trimmed);
    return { okJson: true, data, rawText };
  } catch {
    return { okJson: false, data: null, rawText };
  }
}

async function sendDirectViaMetaGraphApi(params: {
  toDigits: string;
  messageText: string;
  phoneNumberId: string;
  accessToken: string;
  apiVersion: string;
  useTemplate?: boolean;
  templateName?: string;
  languageCode?: string;
  waMeUrl: string;
}): Promise<SendWhatsAppResult> {
  const payload: Record<string, any> =
    params.useTemplate && params.templateName
      ? {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: params.toDigits,
          type: 'template',
          template: {
            name: params.templateName,
            language: { code: params.languageCode || 'en' },
          },
        }
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: params.toDigits,
          type: 'text',
          text: {
            preview_url: false,
            body: params.messageText,
          },
        };

  const metaUrl = `https://graph.facebook.com/${encodeURIComponent(params.apiVersion)}/${encodeURIComponent(params.phoneNumberId)}/messages`;
  const metaRes = await fetch(metaUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const parsed = await safeParseJsonResponse(metaRes);
  const metaJson = parsed.data || {};
  if (!metaRes.ok || metaJson.error || !parsed.okJson) {
    return {
      success: false,
      missingCredentials: false,
      phoneDigits: params.toDigits,
      waMeUrl: params.waMeUrl,
      errorCode: metaJson?.error?.code,
      message: metaJson?.error?.message || `WhatsApp Cloud API returned HTTP ${metaRes.status}.`,
    };
  }

  return {
    success: true,
    deliveryMethod: 'whatsapp_cloud_api',
    phoneDigits: params.toDigits,
    apiMessageId: metaJson?.messages?.[0]?.id || undefined,
    waMeUrl: params.waMeUrl,
    message: `WhatsApp message delivered via Cloud API to +${params.toDigits}.`,
  };
}

async function testDirectViaMetaGraphApi(params: {
  phoneNumberId: string;
  accessToken: string;
  apiVersion: string;
}): Promise<WhatsAppTestResult> {
  const graphUrl = `https://graph.facebook.com/${encodeURIComponent(params.apiVersion)}/${encodeURIComponent(params.phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`;
  const metaRes = await fetch(graphUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
    },
  });
  const parsed = await safeParseJsonResponse(metaRes);
  const metaJson = parsed.data || {};

  if (!metaRes.ok || metaJson.error || !parsed.okJson) {
    return {
      success: false,
      message: metaJson?.error?.message || `Meta WhatsApp API returned HTTP ${metaRes.status}.`,
    };
  }

  return {
    success: true,
    displayPhoneNumber: metaJson.display_phone_number || params.phoneNumberId,
    verifiedName: metaJson.verified_name || 'WhatsApp Business Account',
    qualityRating: metaJson.quality_rating || 'UNKNOWN',
    message: `Connected to ${metaJson.verified_name || 'WhatsApp Business'} (${metaJson.display_phone_number || params.phoneNumberId})!`,
  };
}

export async function sendWhatsAppViaApi(payload: SendWhatsAppRequest): Promise<SendWhatsAppResult> {
  const defaultCountry = payload.defaultCountryCode || '971';
  const toDigits = formatPhoneForWhatsApp(payload.to, defaultCountry);
  const fallbackWaUrl = buildWaMeUrl(payload.to, payload.message, defaultCountry);
  const cleanPhoneId = (payload.phoneNumberId || '').trim();
  const cleanToken = (payload.accessToken || '').trim();
  const cleanVersion = (payload.apiVersion || 'v21.0').trim();

  try {
    const res = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(payload),
    });

    const parsed = await safeParseJsonResponse(res);
    if (!parsed.okJson) {
      // Backend returned HTML or non-JSON (e.g. static proxy / SW fallback) -> try Meta Graph API directly if credentials exist
      if (cleanPhoneId && cleanToken && toDigits.length >= 7) {
        return await sendDirectViaMetaGraphApi({
          toDigits,
          messageText: payload.message,
          phoneNumberId: cleanPhoneId,
          accessToken: cleanToken,
          apiVersion: cleanVersion,
          useTemplate: payload.useTemplate,
          templateName: payload.templateName,
          languageCode: payload.languageCode,
          waMeUrl: fallbackWaUrl,
        });
      }
      return {
        success: false,
        missingCredentials: !cleanPhoneId || !cleanToken,
        phoneDigits: toDigits,
        waMeUrl: fallbackWaUrl,
        message: !cleanPhoneId || !cleanToken
          ? 'WhatsApp Cloud API credentials are not configured. Save Phone Number ID & Access Token or use WhatsApp Web.'
          : 'WhatsApp API backend returned a non-JSON response. Use WhatsApp Web fallback or recheck server status.',
      };
    }

    const data = parsed.data;
    return {
      success: Boolean(data.success),
      missingCredentials: Boolean(data.missingCredentials),
      deliveryMethod: data.deliveryMethod,
      phoneDigits: data.phoneDigits || toDigits,
      apiMessageId: data.apiMessageId,
      waMeUrl: data.waMeUrl || fallbackWaUrl,
      message: data.message || (data.success ? 'WhatsApp sent.' : 'Failed to send WhatsApp message.'),
      errorCode: data.errorCode,
    };
  } catch (err: any) {
    if (cleanPhoneId && cleanToken && toDigits.length >= 7) {
      try {
        return await sendDirectViaMetaGraphApi({
          toDigits,
          messageText: payload.message,
          phoneNumberId: cleanPhoneId,
          accessToken: cleanToken,
          apiVersion: cleanVersion,
          useTemplate: payload.useTemplate,
          templateName: payload.templateName,
          languageCode: payload.languageCode,
          waMeUrl: fallbackWaUrl,
        });
      } catch {
        // fall through to clean error below
      }
    }
    return {
      success: false,
      phoneDigits: toDigits,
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
  const cleanPhoneId = (params.phoneNumberId || '').trim();
  const cleanToken = (params.accessToken || '').trim();
  const cleanVersion = (params.apiVersion || 'v21.0').trim();

  try {
    const res = await fetch('/api/whatsapp/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(params),
    });

    const parsed = await safeParseJsonResponse(res);
    if (!parsed.okJson) {
      // Backend returned HTML (e.g. <!DOCTYPE html>) or non-JSON -> test directly against Meta Cloud API if credentials entered
      if (cleanPhoneId && cleanToken) {
        return await testDirectViaMetaGraphApi({
          phoneNumberId: cleanPhoneId,
          accessToken: cleanToken,
          apiVersion: cleanVersion,
        });
      }
      return {
        success: false,
        message: 'WhatsApp Phone Number ID and Access Token are required to test Cloud API connectivity.',
      };
    }

    const data = parsed.data;
    return {
      success: Boolean(data.success),
      displayPhoneNumber: data.displayPhoneNumber,
      verifiedName: data.verifiedName,
      qualityRating: data.qualityRating,
      message: data.message || (data.success ? 'WhatsApp API connected!' : 'Connection test failed.'),
    };
  } catch (err: any) {
    if (cleanPhoneId && cleanToken) {
      try {
        return await testDirectViaMetaGraphApi({
          phoneNumberId: cleanPhoneId,
          accessToken: cleanToken,
          apiVersion: cleanVersion,
        });
      } catch (metaErr: any) {
        return {
          success: false,
          message: metaErr?.message || 'Failed to verify WhatsApp Cloud API connection.',
        };
      }
    }
    return {
      success: false,
      message: err?.message || 'Network error testing WhatsApp Cloud API.',
    };
  }
}
