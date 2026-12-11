import { exportMemories } from "@/lib/api";

/**
 * Downloads every memory as the export file. Used by the Memories page and by
 * Export memories in Settings. Throws when the backend cannot make the file.
 */
export async function downloadMemoriesExport(): Promise<void> {
  const { blob, fileName } = await exportMemories();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
