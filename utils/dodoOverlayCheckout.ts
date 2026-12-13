/**
 * Dodo Payments Overlay Checkout Integration
 * 弹窗式支付，用户无需离开页面
 */

import { DodoPayments } from 'dodopayments-checkout';

// 记录 SDK 是否已初始化
let isInitialized = false;
let initializedMode: 'test' | 'live' | null = null;

export interface CheckoutCallbacks {
  onSuccess?: (paymentId: string) => void;
  onFailed?: (error: unknown) => void;
  onClosed?: () => void;
}

// 当前回调存储
let currentCallbacks: CheckoutCallbacks = {};

/**
 * 初始化 Dodo Checkout SDK
 */
export function initDodoCheckout(mode: 'test' | 'live' = 'live'): void {
  if (isInitialized) {
    if (initializedMode !== mode) throw new Error('Checkout mode changed. Please refresh the page and try again.');
    console.log('[DodoCheckout] Already initialized');
    return;
  }

  try {
    DodoPayments.Initialize({
      mode,
      displayType: 'overlay',
      onEvent: handleCheckoutEvent,
    });
    
    isInitialized = true;
    initializedMode = mode;
    console.log(`[DodoCheckout] Initialized in ${mode} mode`);
    
    // 预热：预加载 Dodo 资源
    const link = document.createElement('link');
    link.rel = 'preconnect';
    link.href = 'https://checkout.dodopayments.com';
    document.head.appendChild(link);
    
    const link2 = document.createElement('link');
    link2.rel = 'dns-prefetch';
    link2.href = 'https://checkout.dodopayments.com';
    document.head.appendChild(link2);
    
    const link3 = document.createElement('link');
    link3.rel = 'preconnect';
    link3.href = 'https://live.dodopayments.com';
    document.head.appendChild(link3);
    
  } catch (error) {
    console.error('[DodoCheckout] Failed to initialize:', error);
    throw error;
  }
}

/**
 * 处理支付事件
 */
function handleCheckoutEvent(event: any): void {
  console.log('[DodoCheckout] Event received:', event);

  // Dodo SDK 使用 event_type 而不是 type
  const eventType = event.event_type;

  console.log('[DodoCheckout] Event type:', eventType);

  switch (eventType) {
    case 'checkout.payment_page_opened':
      console.log('[DodoCheckout] Payment page opened');
      break;

    case 'checkout.form_ready':
      console.log('[DodoCheckout] Form ready');
      break;

    case 'payment.success':
    case 'checkout.success':
      console.log('[DodoCheckout] Payment successful!');
      if (currentCallbacks.onSuccess) {
        const paymentId = event.data?.payment_id || 'unknown';
        currentCallbacks.onSuccess(paymentId);
      }
      currentCallbacks = {};
      break;

    case 'payment.failed':
    case 'checkout.failed':
      console.log('[DodoCheckout] Payment failed');
      if (currentCallbacks.onFailed) {
        currentCallbacks.onFailed(event.data);
      }
      currentCallbacks = {};
      break;

    case 'checkout.closed':
      console.log('[DodoCheckout] Checkout closed!');
      if (currentCallbacks.onClosed) {
        currentCallbacks.onClosed();
      }
      currentCallbacks = {};
      break;

    default:
      console.log('[DodoCheckout] Other event:', eventType);
      break;
  }
}

/**
 * 打开弹窗支付
 */
export function openOverlayCheckout(
  checkoutUrl: string, 
  callbacks?: CheckoutCallbacks,
  mode: 'test' | 'live' = 'live',
): void {
  if (!isInitialized) {
    initDodoCheckout(mode);
  } else if (initializedMode !== mode) {
    throw new Error('Checkout mode changed. Please refresh the page and try again.');
  }

  currentCallbacks = callbacks || {};

  try {
    DodoPayments.Checkout.open({ checkoutUrl });
    console.log('[DodoCheckout] Overlay opened');
  } catch (error) {
    console.error('[DodoCheckout] Failed to open:', error);
    throw error;
  }
}
