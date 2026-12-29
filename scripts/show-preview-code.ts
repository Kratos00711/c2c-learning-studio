import { previewTotp } from './preview-totp.ts';
const secret = process.env.VENTURE_PREVIEW_TOTP_SECRET;
if (!secret) throw new Error('Preview MFA has not been configured');
console.log(previewTotp(secret));
