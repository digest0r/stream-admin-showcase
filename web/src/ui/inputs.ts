/** Apply the same password rules to account creation, first login and password reset. */
export const newPassword = {
  type: "password",
  autoComplete: "new-password",
  minLength: 12,
  maxLength: 256,
  required: true,
} as const;

/** Mask single-line secrets without inviting login autofill. Fall back to native masking when necessary. */
export const secretInput = {
  className: "secret-single-line",
  type: typeof CSS !== "undefined" && CSS.supports("-webkit-text-security", "disc") ? "text" : "password",
  autoComplete: "off",
  autoCapitalize: "none",
  autoCorrect: "off",
  spellCheck: false,
} as const;
