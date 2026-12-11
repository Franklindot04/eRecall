import { logoImage } from "@/lib/icon-image";

// A PNG tab icon for browsers that do not show the drawn one.
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return logoImage(size.width, true);
}
