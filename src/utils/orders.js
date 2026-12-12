// Orders are stored without a payment method, but Razorpay payment ids always start with "pay_".
export const isPaidOnline = (order) => String(order?.paymentId || '').startsWith('pay_');
