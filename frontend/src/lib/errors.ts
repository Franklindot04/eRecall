import { ApiError } from "@/lib/api";

/** The text to show for a failed request. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}
