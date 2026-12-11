import { logoImage } from "@/lib/icon-image";

// The icon iPhone and iPad use when the app is added to the home screen.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return logoImage(size.width, false);
}
