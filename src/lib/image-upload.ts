/** Only use this after the server explicitly confirms that an image save failed. */
export class ImageSaveRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageSaveRejectedError";
  }
}
