import { expect, it } from 'vitest';
import { simpleParser } from 'mailparser';
import { messageCode, verificationCode } from '../src/mail/verificationCode.ts';

it.each([
  ['', 'Your login password is abc123', null],
  ['Your one time code', 'Your one time code is: 00123', '00123'],
  ['181787 is your Bunnings security code to sign in', '', '181787'],
  ['Your login code', 'Your code is 023456', '023456'],
  ['', 'Código de verificación: 012345', '012345'],
  ['', 'Your verification code is 992233. Security code: 123456', null],
  ['181787 is your Bunnings security code to sign in', 'Your security code is 181787.', '181787'],
  ['001234 is your login code', '', '001234'],
  ['Login', 'Your OTP: 012 345. Expires in 10 minutes.', '012345'],
  ['', 'One-time password: Ab12C4', 'Ab12C4'],
  ['', 'Use 0421 to verify your email', '0421'],
  ['Your sign-in code', 'Hello\n12345678\nExpires soon', '12345678'],
  ['', 'Verification code:\n0 1 2 3 4 5', '012345'],
  ['', '123-456 is your authentication code', '123456'],
  ['Order 123456', 'Invoice number 789456', null],
  ['Discount code: 123456', 'Use 123456 for a discount', null],
  ['Re: Your OTP: 123456', '> OTP: 123456', null],
  ['', 'On Monday someone wrote:\nOTP: 123456', null],
  ['OTP 123456', 'Your OTP is 789012', null],
  ['', 'Security code: 123456789', null],
  ['', 'Security code: 1234-5678-9012', null],
  ['', 'Verification code: https://example.org/123456', null],
] as const)('detects %s / %s', (subject, text, expected) => {
  expect(verificationCode(subject, text)).toBe(expected);
});

it('reads HTML-only mail through the production parser', async () => {
  const mail = await simpleParser('Content-Type: text/html; charset=utf-8\r\n\r\n<p>Your verification code is</p><b>001234</b>');
  expect(verificationCode(mail.subject, mail.text)).toBe('001234');
});

it('finds a password reset code in the HTML alternative and preserves leading zeros', () => {
  expect(messageCode({
    subject: 'Account password reset',
    text: 'Please view in HTML.',
    html: '<p>Your security code is <strong>001234</strong>. This code is valid for 5 minutes.</p>',
  })).toBe('001234');
});
