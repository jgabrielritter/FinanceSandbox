/**
 * Sending sign-in codes. Only a development mailer exists: choosing an email
 * provider is a cost and licensing decision still to make (non-negotiable 7),
 * and config.ts refuses to start in production without one.
 */

export interface Mailer {
  sendSignInCode(to: string, code: string, expiresInMinutes: number): Promise<void>;
}

/** Prints the code to the server log. Development only. */
export class LogMailer implements Mailer {
  async sendSignInCode(to: string, code: string, expiresInMinutes: number): Promise<void> {
    console.info(`[dev mail] Finance Sandbox sign-in code for ${to}: ${code} (expires in ${expiresInMinutes} minutes)`);
  }
}
