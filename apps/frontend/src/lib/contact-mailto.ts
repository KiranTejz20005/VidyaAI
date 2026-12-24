/** The address already published in the site footer and FAQ. */
export const CONTACT_EMAIL = 'info.vidhyaai@gmail.com';

export interface ContactRequest {
  name: string;
  email: string;
  school: string;
  role: string;
  message: string;
}

/** A pre-filled e-mail: the site has no endpoint that stores contact requests. */
export function contactMailto(request: ContactRequest, type: 'meeting' | 'contact'): string {
  const subject = `${type === 'meeting' ? 'Onboarding call' : 'VidyaAI enquiry'}: ${request.school.trim()}`;
  const body = [
    `Name: ${request.name.trim()}`,
    `E-mail: ${request.email.trim()}`,
    `School: ${request.school.trim()}`,
    `Role: ${request.role}`,
    ...(request.message.trim() ? ['', request.message.trim()] : []),
  ].join('\r\n');
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
