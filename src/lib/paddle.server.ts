// SCAFFOLD — Paddle adapter mirroring the Stripe interface.
// Not wired to UI yet (Phase 12+).
export interface PaymentCheckoutArgs {
  amountCents: number;
  currency: string;
  description: string;
  customerEmail?: string;
  successUrl: string;
  cancelUrl: string;
  metadata?: Record<string, string>;
}

export interface PaymentCheckoutResult {
  url: string;
  id: string;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function createPaddleCheckout(_args: PaymentCheckoutArgs): Promise<PaymentCheckoutResult> {
  throw new Error("Paddle integration not enabled yet. Configure PADDLE_API_KEY to enable.");
}

export async function verifyPaddleWebhook(_body: string, _signature: string): Promise<boolean> {
  return false;
}
