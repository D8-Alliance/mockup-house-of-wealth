import { mockAuthProvider } from './mockAuthProvider';
import { oidcAuthProvider } from './oidcAuthProvider';
import { AuthMode, AuthState, LoginCredentials, RegisterCredentials, AuthSession, AuthUser } from '../types/authTypes';
import { UserRole } from '../../rbac/types';
import { auditLogger } from '../../audit/auditLogger';

export interface IAuthProvider {
  getAuthState(): AuthState;
  login(credentials: LoginCredentials): { success: boolean; mfaRequired?: boolean; challengeId?: string; error?: string; session?: AuthSession };
  completeMfa(challengeId: string, otpCode: string, selectedRole: UserRole): { success: boolean; error?: string; session?: AuthSession };
  register(credentials: RegisterCredentials): { success: boolean; error?: string; session?: AuthSession; user?: AuthUser };
  /** endSingleSignOn: the user chose to sign out, so end the identity provider's session as well. */
  logout(options?: { endSingleSignOn?: boolean }): void;
  switchRole(targetRole: UserRole): boolean;
  setMode(mode: AuthMode): void;
  enterAsGuest(): void;
  initialize?(): Promise<void>;
  /** Renews an expired or expiring access token before a request; providers without tokens to renew omit it. */
  ensureFreshSession?(): Promise<boolean>;
}

class AuthService {
  private provider: IAuthProvider;

  constructor(provider: IAuthProvider) {
    this.provider = provider;
  }

  public setProvider(newProvider: IAuthProvider): void {
    this.provider = newProvider;
  }

  public getAuthState(): AuthState {
    return this.provider.getAuthState();
  }

  public login(credentials: LoginCredentials) {
    return this.provider.login(credentials);
  }

  public completeMfa(challengeId: string, otpCode: string, selectedRole: UserRole) {
    return this.provider.completeMfa(challengeId, otpCode, selectedRole);
  }

  public register(credentials: RegisterCredentials) {
    return this.provider.register(credentials);
  }

  public logout(options?: { endSingleSignOn?: boolean }): void {
    this.provider.logout(options);
  }

  public switchRole(targetRole: UserRole): boolean {
    return this.provider.switchRole(targetRole);
  }

  public setMode(mode: AuthMode): void {
    if (mode === 'PRODUCTION' && this.provider === mockAuthProvider) {
      this.provider.logout();
      this.provider = oidcAuthProvider;
    } else if (mode !== 'PRODUCTION' && this.provider === oidcAuthProvider) {
      this.provider.logout();
      this.provider = mockAuthProvider;
    }
    this.provider.setMode(mode);
  }

  public async ensureFreshSession(): Promise<boolean> {
    return this.provider.ensureFreshSession ? this.provider.ensureFreshSession() : true;
  }

  public async initialize(): Promise<void> {
    await this.provider.initialize?.();
  }

  public enterAsGuest(): void {
    this.provider.enterAsGuest();
  }

  public requestPasswordReset(email: string): { success: boolean; message: string } {
    auditLogger.logEvent({
      userId: 'ANONYMOUS',
      organisationId: 'GLOBAL',
      countryNodeId: 'GLOBAL',
      role: 'Guest',
      action: 'PASSWORD_RESET_REQUEST' as any,
      resourceType: 'Authentication',
      resourceId: email,
      result: 'Success',
      metadata: { simulated: true }
    });
    return {
      success: true,
      message: `Demo Mode — Password reset email simulated and sent to ${email}.`
    };
  }
}

const defaultProvider = import.meta.env.VITE_AUTH_MODE === 'PRODUCTION'
  ? oidcAuthProvider
  : mockAuthProvider;

export const authService = new AuthService(defaultProvider);
