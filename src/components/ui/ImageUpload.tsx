"use client";

import { toast } from "sonner";

import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

interface ImageUploadProps {
  onUploadComplete: (url: string) => void | Promise<void>;
  initialUrl?: string | null;
  onUploadingChange?: (loading: boolean) => void;
}

export function ImageUpload({
  onUploadComplete,
  initialUrl,
  onUploadingChange,
}: ImageUploadProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [localPreview, setLocalPreview] = useState<{
    source: string | null;
    url: string | null;
  }>({ source: initialUrl || null, url: initialUrl || null });
  const previewUrl =
    localPreview.source === (initialUrl || null)
      ? localPreview.url
      : initialUrl || null;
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
    if (!file || isUploading) return;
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

    setIsUploading(true);
    onUploadingChange?.(true);
    let supabase: ReturnType<typeof createClient> | null = null;
    let uploadedPath: string | null = null;
    try {
      supabase = createClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError || !user) throw new Error("Sign in to upload an image.");
      const extension = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/avif": "avif",
      }[file.type];
      const filePath = `${user.id}/${crypto.randomUUID()}.${extension}`;

      const { error } = await supabase.storage
        .from("gear")
        .upload(filePath, file, { contentType: file.type, upsert: false });

      if (error) {
        throw error;
      }
      uploadedPath = filePath;

      // Get Public URL
      const { data } = supabase.storage.from("gear").getPublicUrl(filePath);

      await onUploadComplete(data.publicUrl);
      setPreviewUrl(data.publicUrl);
    } catch (error) {
      // A failed database save must not leave the new image in storage.
      if (uploadedPath && supabase) {
        try {
          const { error: cleanupError } = await supabase.storage
            .from("gear")
            .remove([uploadedPath]);
          if (cleanupError)
            console.error("Failed to clean up unused image:", cleanupError);
        } catch (cleanupError) {
          console.error("Failed to clean up unused image:", cleanupError);
        }
      }
      console.error("Error uploading image:", error);
      setPreviewUrl(initialUrl || null);
      toast.error(
        error instanceof Error ? error.message : "Error uploading image!",
      );
    } finally {
      setIsUploading(false);
      onUploadingChange?.(false);
      e.target.value = "";
    }
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <div
        className={`relative flex h-32 w-32 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed transition-all
        ${previewUrl ? "border-emerald-500 bg-black" : "border-neutral-300 bg-neutral-50 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800"}`}
      >
        {previewUrl ? (
          <img
            src={previewUrl}
            alt="Preview"
            className="h-full w-full object-cover"
          />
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
