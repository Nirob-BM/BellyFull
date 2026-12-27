// Central site identity. Change phone/WhatsApp/email/address/domain here only.
// NOTE: restaurant phone and WhatsApp number currently differ in the old code;
// both kept as-is pending owner confirmation.
export const SITE_URL = (import.meta.env?.VITE_SITE_URL as string | undefined)?.replace(/\/$/, "") || "https://bellyfull.lovable.app";
export const RESTAURANT_PHONE_DISPLAY = "01863-339695";
export const RESTAURANT_PHONE_TEL = "+8801863339695";
export const WHATSAPP_NUMBER = "8801308697630";
export const RESTAURANT_EMAIL = "bellyfull2022@gmail.com";
// Single source for the Google rating/count shown in Hero + Testimonials.
// Update here only when the Google profile numbers change.
export const GOOGLE_REVIEW_COUNT = 222;
export const GOOGLE_RATING = 4.0;
export const RESTAURANT_ADDRESS = "53, Opposite of Tomaltola Primary School, Rothkhola, Kishoreganj 2300, Dhaka Division, Bangladesh";
