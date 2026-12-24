import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import type { AppBackground } from "@/lib/store/slices/ui";

type BackgroundSource = Pick<AppBackground, "image" | "file">;

/** Whether the background was uploaded, as opposed to linked by URL. */
export const isUploadedBackground = ({
  image,
  file,
}: BackgroundSource): boolean => file !== "" || image.startsWith("data:");

/** Where to load the background from; empty when there is none. */
export const backgroundImageUrl = ({ image, file }: BackgroundSource): string =>
  file ? convertFileSrc(file) : image;

/** Shows an uploaded image and moves it from the settings into its own file. */
export const uploadBackground = async (dataUrl: string): Promise<void> => {
  const { updateAppBackground } = usePersistedStore.getState();
  updateAppBackground({ image: dataUrl, file: "" });
  try {
    const file = await invoke<string>("store_app_background", { dataUrl });
    // The user may have picked another one meanwhile.
    if (usePersistedStore.getState().appBackground.image === dataUrl) {
      updateAppBackground({ image: "", file });
    }
  } catch (error) {
    // The settings still hold the image, so it keeps working.
    logger.withError(error).warn("Could not store the background in a file");
  }
};

/** Shows the image at a URL, or none for an empty one, instead of an upload. */
export const linkBackground = (url: string): void =>
  usePersistedStore.getState().updateAppBackground({ image: url, file: "" });

/**
 * Deletes replaced images. Only the settings as loaded tell which are unused,
 * so this finishes before the user can pick another.
 */
export const removeUnusedBackgrounds = async (): Promise<void> => {
  const { file } = usePersistedStore.getState().appBackground;
  try {
    await invoke("remove_unused_app_backgrounds", { keep: file || null });
  } catch (error) {
    logger.withError(error).warn("Could not remove unused background images");
  }
};

/** Moves a background saved inside the settings by an earlier version. */
export const migrateBackground = async (): Promise<void> => {
  const { image } = usePersistedStore.getState().appBackground;
  if (image.startsWith("data:")) await uploadBackground(image);
};
