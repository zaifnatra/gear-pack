"use client";

import { toast } from "sonner";

import { useState, useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { discardGearUploads } from "@/app/actions/gear";
import { ImageSaveRejectedError } from "@/lib/image-upload";
import { discardQueuedUploads } from "@/lib/upload-cleanup";

interface ImageUploadProps {
  onUploadComplete: (url: string, isCurrent?: () => boolean) => void | Promise<void>;
  initialUrl?: string | null;
  onUploadingChange?: (loading: boolean) => void;
  onUploadCreated?: (upload: { path: string; url: string }) => void;
}

export function ImageUpload({
  onUploadComplete,
  initialUrl,
  onUploadingChange,
  onUploadCreated,
}: ImageUploadProps) {
  const [isUploading, setIsUploading] = useState(false);
  const active = useRef(true);
  const attempt = useRef(0);
  const busy = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const uncertainObjects = useRef(new Set<string>());
  const [localPreview, setLocalPreview] = useState<{
    source: string | null;
    url: string | null;
  }>({ source: initialUrl || null, url: initialUrl || null });
  const previewUrl =
    localPreview.source === (initialUrl || null)
      ? localPreview.url
      : initialUrl || null;
  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const setPreviewUrl = (url: string | null) =>
    setLocalPreview({ source: initialUrl || null, url });

  useEffect(
    () => () => {
      if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || busy.current) return;
    if (
      !["image/jpeg", "image/png", "image/webp", "image/avif"].includes(
        file.type,
      ) ||
      file.size > 5 * 1024 * 1024
    ) {
      toast.error("Choose a JPG, PNG, WebP, or AVIF image under 5 MB.");
      e.target.value = "";
      return;
    }

    // Show local preview immediately
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);

    busy.current = true;
    const currentAttempt = ++attempt.current;
    let expired = false;
    const current = () => active.current && !expired && attempt.current === currentAttempt;
    setIsUploading(true);
    onUploadingChange?.(true);
    let supabase: ReturnType<typeof createClient> | null = null;
    let uploadedPath: string | null = null;
    let saveAttempted = false;
    let uploadedUrl: string | null = null;
    let ownerId: string | null = null;
    const discardLateUpload = () => {
      if (ownerId && uploadedPath)
        void discardQueuedUploads(ownerId, [uploadedPath], discardGearUploads).catch(() => {});
    };
    const work = async () => {
      try {
        supabase = createClient();
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError || !user) throw new Error("Sign in to upload an image.");
        if (!current()) return;
        ownerId = user.id;
        const extension = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "image/avif": "avif",
        }[file.type];
        const filePath = `${user.id}/${crypto.randomUUID()}.${extension}`;

        uploadedPath = filePath;
        const { error } = await supabase.storage
          .from("gear")
          .upload(filePath, file, { contentType: file.type, upsert: false });

        if (error) {
          throw error;
        }
        if (!current()) {
          discardLateUpload();
          return;
        }

        // Get Public URL
        const { data } = supabase.storage.from("gear").getPublicUrl(filePath);
        uploadedUrl = data.publicUrl;
        onUploadCreated?.({ path: filePath, url: data.publicUrl });

        saveAttempted = true;
        if (!active.current)
          throw new ImageSaveRejectedError("The image form was closed before saving.");
        await onUploadComplete(data.publicUrl, current);
        if (!current()) return;
        setPreviewUrl(data.publicUrl);
        // A confirmed replacement lets the server discard older uncertain uploads
        // only after checking that no saved image references still use them.
        if (uncertainObjects.current.size) {
          const obsolete = [...uncertainObjects.current].filter(path => path !== filePath);
          if (obsolete.length) {
            try {
              const success = await discardQueuedUploads(user.id, obsolete, discardGearUploads);
              if (success) obsolete.forEach(path => uncertainObjects.current.delete(path));
            } catch { /* Keep uncertain objects for a later confirmed replacement. */ }
          }
        }
      } catch (error) {
        // Transport failure is ambiguous: a database write may have committed.
        const uncertainSave = saveAttempted && !(error instanceof ImageSaveRejectedError);
        if (uploadedPath && uncertainSave) uncertainObjects.current.add(uploadedPath);
        if (uploadedPath && supabase) {
          try {
            if (!saveAttempted) {
              if (ownerId) await discardQueuedUploads(ownerId, [uploadedPath], discardGearUploads);
            } else if (!uncertainSave && ownerId) {
              const success = await discardQueuedUploads(ownerId, [uploadedPath], discardGearUploads);
              if (!success) console.error("Failed to clean up unused image");
            }
          } catch (cleanupError) {
            console.error("Failed to clean up unused image:", cleanupError);
          }
        }
        if (current()) {
          console.error("Error uploading image:", error);
          setPreviewUrl(uncertainSave ? uploadedUrl || initialUrl || null : initialUrl || null);
          toast.error(
            error instanceof Error ? error.message : "Error uploading image!",
          );
        }
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        work(),
        new Promise<void>(resolve => {
          timer = setTimeout(() => {
            expired = true;
            if (saveAttempted && uploadedPath) uncertainObjects.current.add(uploadedPath);
            else discardLateUpload();
            if (active.current && attempt.current === currentAttempt) {
              setPreviewUrl(saveAttempted ? uploadedUrl || initialUrl || null : initialUrl || null);
              toast.error(saveAttempted
                ? "Image save timed out. It may have saved. Check the image before trying again."
                : "Image upload timed out. Please try again.");
            }
            resolve();
          }, 15_000);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      if (attempt.current === currentAttempt) {
        busy.current = false;
        if (active.current) {
          setIsUploading(false);
          onUploadingChange?.(false);
          e.target.value = "";
        }
      }
    }
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <div
        className={`relative flex h-32 w-32 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed transition-all focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-emerald-700
        ${previewUrl ? "border-emerald-500 bg-black" : "border-neutral-300 bg-neutral-50 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800"}`}
      >
        {previewUrl && previewUrl !== failedPreview ? (
          // Native images support temporary blob URLs before the upload finishes.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="Preview"
            className="h-full w-full object-cover"
            onError={() => setFailedPreview(previewUrl)}
          />
        ) : previewUrl ? (
          <p role="status" className="px-3 text-center text-xs text-white">
            Preview unavailable. Choose another image.
          </p>
        ) : (
          <div className="flex flex-col items-center text-neutral-400">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
              <circle cx="9" cy="9" r="2" />
              <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
            </svg>
            <span className="text-xs mt-1">Upload</span>
          </div>
        )}

        <input
          aria-label="Upload gear image"
          disabled={isUploading}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          onChange={handleFileChange}
          className="absolute inset-0 cursor-pointer opacity-0"
        />

        {isUploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
          </div>
        )}
      </div>
    </div>
  );
}
