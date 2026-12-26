import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  stripeWebhookCloudFunction,
  handleStripeWebhookPayload,
  syncStripeChargesWithFirestore,
} from './src/server/stripeWebhookHelper.js';
import { db } from './src/firebase.js';
import { doc, getDoc } from 'firebase/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// Stripe Webhook Endpoint (Uses Cloud Function helper with raw body parsing for signature verification)
app.post(
  '/api/stripe/webhook',
  express.raw({ type: 'application/json' }),
  async (req: express.Request, res: express.Response) => {
    return stripeWebhookCloudFunction(req, res);
  }
);

// Regular JSON body parser for auxiliary API endpoints
app.use(express.json());

// Simulated Webhook Test Endpoint (for admin testing and automated verification without live Stripe signatures)
app.post('/api/stripe/simulate-webhook', async (req: express.Request, res: express.Response) => {
  try {
    const payload = req.body;
    console.log('[Stripe Webhook Simulation]: Processing test event...');
    const result = await handleStripeWebhookPayload(payload);
    res.status(result.status === 'error' && !result.received ? 400 : 200).json(result);
  } catch (err: any) {
    console.error('[Stripe Webhook Simulation Error]:', err);
    res.status(500).json({
      received: false,
      status: 'error',
      message: err?.message || 'Error processing webhook simulation',
    });
  }
});

// Reconcile and synchronize real charges (both successful and failed) directly from Stripe API into Firestore
app.all('/api/stripe/sync-charges', async (_req: express.Request, res: express.Response) => {
  try {
    const snap = await getDoc(doc(db, 'settings', 'global'));
    const sData = snap.data() || {};
    const isLive = sData.stripeMode !== 'test';
    const secretKey = (
      (isLive
        ? (sData.stripeLiveSecretKey || sData.stripeSecretKey)
        : (sData.stripeSecretKey || sData.stripeLiveSecretKey)) ||
      process.env.STRIPE_SECRET_KEY ||
      ''
    ).trim();

    if (!secretKey) {
      return res.status(400).json({
        success: false,
        message: 'No Stripe Secret Key configured. Please configure your key in System Settings > Stripe Gateway.',
      });
    }

    const result = await syncStripeChargesWithFirestore(secretKey);
    res.json({
      success: true,
      message: `Synchronized ${result.syncedCount} new & ${result.reconciledCount || 0} reconciled Stripe payment(s) (${result.newFailuresCount} declined/failed recorded).`,
      ...result,
    });
  } catch (err: any) {
    console.error('[Stripe Sync Error]:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'Failed to synchronize with Stripe API.',
    });
  }
});

// Webhook Configuration & Health Status Info
app.get('/api/stripe/webhook-info', (_req: express.Request, res: express.Response) => {
  res.json({
    configured: true,
    endpoint: '/api/stripe/webhook',
    simulationEndpoint: '/api/stripe/simulate-webhook',
    syncChargesEndpoint: '/api/stripe/sync-charges',
    cloudFunctionHelper: 'src/server/stripeWebhookHelper.ts',
    cloudFunctionEntrypoint: 'stripeWebhookCloudFunction',
    automatedFirestoreCreditAllocation: true,
    eventsSupported: [
      'charge.succeeded',
      'payment_intent.succeeded',
      'checkout.session.completed',
      'invoice.payment_succeeded',
      'charge.failed',
      'payment_intent.payment_failed',
    ],
    realtimeVerification: 'Active via Stripe Webhook Cloud Function + Firestore Credit Allocator',
  });
});

// Normalize WhatsApp recipient digits cleanly
function normalizeWhatsAppDigits(rawPhone: string, defaultCountryCode = '971'): string {
  let digits = String(rawPhone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && defaultCountryCode) {
    digits = `${defaultCountryCode.replace(/[^0-9]/g, '')}${digits.slice(1)}`;
  }
  return digits;
}

// Verify Meta WhatsApp Cloud API connectivity
app.post('/api/whatsapp/test', async (req: express.Request, res: express.Response) => {
  try {
    const snap = await getDoc(doc(db, 'settings', 'global'));
    const sData = snap.data() || {};

    const phoneNumberId = String(
      req.body?.phoneNumberId || sData.whatsappPhoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || ''
    ).trim();
    const accessToken = String(
      req.body?.accessToken || sData.whatsappAccessToken || process.env.WHATSAPP_ACCESS_TOKEN || ''
    ).trim();
    const apiVersion = String(
      req.body?.apiVersion || sData.whatsappApiVersion || 'v21.0'
    ).trim();

    if (!phoneNumberId || !accessToken) {
      return res.status(400).json({
        success: false,
        message: 'WhatsApp Phone Number ID and Access Token are required to test Cloud API connectivity.',
      });
    }

    const graphUrl = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`;
    const metaRes = await fetch(graphUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    const metaJson: any = await metaRes.json().catch(() => ({}));

    if (!metaRes.ok || metaJson.error) {
      return res.status(400).json({
        success: false,
        message: metaJson?.error?.message || `Meta WhatsApp API returned HTTP ${metaRes.status}.`,
        errorCode: metaJson?.error?.code,
      });
    }

    return res.json({
      success: true,
      displayPhoneNumber: metaJson.display_phone_number || phoneNumberId,
      verifiedName: metaJson.verified_name || 'WhatsApp Business Account',
      qualityRating: metaJson.quality_rating || 'UNKNOWN',
      message: `Connected to ${metaJson.verified_name || 'WhatsApp Business'} (${metaJson.display_phone_number || phoneNumberId})!`,
    });
  } catch (err: any) {
    console.error('[WhatsApp API Test Error]:', err);
    return res.status(500).json({
      success: false,
      message: err?.message || 'Failed to verify WhatsApp Cloud API connection.',
    });
  }
});

// Send WhatsApp SMS / Message through Meta WhatsApp Cloud API (with wa.me fallback URL when unconfigured)
app.post('/api/whatsapp/send', async (req: express.Request, res: express.Response) => {
  try {
    const snap = await getDoc(doc(db, 'settings', 'global'));
    const sData = snap.data() || {};

    const defaultCountryCode = String(sData.whatsappDefaultCountryCode || '971').trim();
    const toDigits = normalizeWhatsAppDigits(req.body?.to || '', defaultCountryCode);
    const messageText = String(req.body?.message || '').trim();
    const useTemplate = Boolean(req.body?.useTemplate && req.body?.templateName);
    const templateName = String(req.body?.templateName || '').trim();
    const languageCode = String(req.body?.languageCode || 'en').trim();

    if (!toDigits || toDigits.length < 7) {
      return res.status(400).json({
        success: false,
        message: 'Valid recipient WhatsApp phone number with country code is required.',
      });
    }

    if (!messageText && !useTemplate) {
      return res.status(400).json({
        success: false,
        message: 'Message text cannot be empty.',
      });
    }

    const waMeUrl = `https://wa.me/${toDigits}?text=${encodeURIComponent(messageText)}`;
    const phoneNumberId = String(
      req.body?.phoneNumberId || sData.whatsappPhoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || ''
    ).trim();
    const accessToken = String(
      req.body?.accessToken || sData.whatsappAccessToken || process.env.WHATSAPP_ACCESS_TOKEN || ''
    ).trim();
    const apiVersion = String(sData.whatsappApiVersion || 'v21.0').trim();

    if (!phoneNumberId || !accessToken) {
      return res.json({
        success: false,
        missingCredentials: true,
        phoneDigits: toDigits,
        waMeUrl,
        message:
          'WhatsApp Cloud API credentials are not configured yet. Save Phone Number ID & Access Token in WhatsApp API Settings or send via WhatsApp Web fallback.',
      });
    }

    const payload: Record<string, any> = useTemplate
      ? {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: toDigits,
          type: 'template',
          template: {
            name: templateName,
            language: { code: languageCode },
          },
        }
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: toDigits,
          type: 'text',
          text: {
            preview_url: false,
            body: messageText,
          },
        };

    const metaUrl = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;
    const metaRes = await fetch(metaUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const metaJson: any = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok || metaJson.error) {
      return res.json({
        success: false,
        missingCredentials: false,
        phoneDigits: toDigits,
        waMeUrl,
        errorCode: metaJson?.error?.code,
        message: metaJson?.error?.message || `WhatsApp Cloud API failed with status ${metaRes.status}.`,
      });
    }

    return res.json({
      success: true,
      deliveryMethod: 'whatsapp_cloud_api',
      phoneDigits: toDigits,
      apiMessageId: metaJson?.messages?.[0]?.id || undefined,
      waMeUrl,
      message: `WhatsApp message delivered via Cloud API to +${toDigits}.`,
    });
  } catch (err: any) {
    console.error('[WhatsApp API Send Error]:', err);
    return res.status(500).json({
      success: false,
      message: err?.message || 'Unexpected error communicating with WhatsApp Cloud API.',
    });
  }
});

// Guarantee JSON response for any unmatched /api/* route (never return HTML)
app.all('/api/*', (req: express.Request, res: express.Response) => {
  res.status(404).json({
    success: false,
    error: `API route ${req.method} ${req.originalUrl} not found`,
  });
});

// Catch-all JSON error handler for API routes
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.originalUrl?.startsWith('/api')) {
    console.error('[API Error]:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Internal Server Error',
    });
  }
  next(err);
});

// Mount Vite Dev Server in Development
if (process.env.NODE_ENV !== 'production') {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: {
      middlewareMode: true,
      hmr: false,
    },
    appType: 'custom',
  });
  app.use(vite.middlewares);

  app.use('*', async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const url = req.originalUrl;
    if (url.startsWith('/api')) return next();
    try {
      let template = await fs.promises.readFile(path.resolve(__dirname, 'index.html'), 'utf-8');
      template = await vite.transformIndexHtml(url, template);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
} else {
  // Static Production Serving
  app.use(express.static(path.resolve(__dirname, 'dist')));
  app.use('*', (req: express.Request, res: express.Response) => {
    if (req.originalUrl.startsWith('/api')) {
      return res.status(404).json({ error: 'API route not found' });
    }
    res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on http://0.0.0.0:${PORT}`);
});
