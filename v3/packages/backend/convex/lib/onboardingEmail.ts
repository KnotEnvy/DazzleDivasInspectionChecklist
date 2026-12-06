import { buildPasswordSetupEmail, emailDeliveryKey, sendResendEmail } from './resendService';

export { buildPasswordSetupEmail };

export async function sendPasswordSetupEmail(params: Parameters<typeof buildPasswordSetupEmail>[0]) {
  await sendResendEmail({
    ...buildPasswordSetupEmail(params),
    to: params.recipientEmail,
    category: 'staff_invite',
    idempotencyKey: await emailDeliveryKey('staff_invite', JSON.stringify([params.recipientEmail, params.inviteUrl])),
  });
}
