import { Router } from 'express';
import { AuthController } from '../controllers/authController';
import { OrganizationController } from '../controllers/organizationController';
import { authenticateToken } from '../middleware/auth';
import { createRateLimiter } from '../middleware/security';

const router = Router();

const authStrictLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyPrefix: 'auth',
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});

const otpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyPrefix: 'otp',
  message: 'Too many password reset or OTP attempts. Please try again later.',
});

router.post('/register', authStrictLimiter, AuthController.register);
router.post('/register-organization', authStrictLimiter, OrganizationController.registerOrganization);
router.post('/login', authStrictLimiter, AuthController.login);
router.post('/firebase-login', authStrictLimiter, AuthController.firebaseLogin);
router.get('/me', authenticateToken, AuthController.me);

router.post('/forgot-password', otpLimiter, AuthController.forgotPassword);
router.post('/verify-otp', otpLimiter, AuthController.verifyOtp);
router.post('/reset-password', otpLimiter, AuthController.resetPassword);

// Multi-Organization Secure Invitation Routes
router.get('/invitation', AuthController.getInvitation);
router.post('/accept-invitation', AuthController.acceptInvitation);

export default router;
