import { Button } from "@deadlock-mods/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@deadlock-mods/ui/components/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@deadlock-mods/ui/components/form";
import { Input } from "@deadlock-mods/ui/components/input";
import { zodResolver } from "@hookform/resolvers/zod";
import React, {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { InlineMessage } from "@/components/shared/inline-message";
import { generateFallbackModSVG } from "@/lib/file-patterns";
import { cn } from "@/lib/utils";

export type ModMetadata = {
  name: string;
  author?: string;
  link?: string;
  description?: string;
  imageFile?: File | null;
  imageSrc?: string;
};

export type ModMetadataFormProps = {
  initial?: Partial<ModMetadata>;
  title?: string;
  description?: string;
  hideCardChrome?: boolean;
  // Shown while no image is chosen, such as a cover rendered from the files.
  defaultImageSrc?: string | null;
  defaultImagePending?: boolean;
  imageNote?: string;
  // Each file becomes a mod named after it, so there is no name to ask for.
  hideName?: boolean;
};

export type ModMetadataFormHandle = {
  validateAndGet: () => Promise<ModMetadata | null>;
  reset: () => void;
};

const DEFAULT_IMAGE = "/assets/mod-placeholder.png";

const generateFallbackSVG = (): string => {
  const rawSvg = generateFallbackModSVG();
  return `data:image/svg+xml;utf8,${encodeURIComponent(rawSvg)}`;
};

// Define regex patterns at top level for performance
const IMAGE_FILE_EXTENSION_REGEX = /\.(jpe?g|png|webp|gif|svg)$/i;

const SAFE_PREVIEW_REGEX = /^(blob:|data:image\/|\/|https?:\/\/)/i;

const sanitizePreviewUrl = (url: string | undefined): string | undefined => {
  if (!url) return undefined;
  return SAFE_PREVIEW_REGEX.test(url.trim()) ? url : undefined;
};

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);

const isAllowedImageFile = (file: File): boolean =>
  ALLOWED_IMAGE_TYPES.has(file.type) ||
  IMAGE_FILE_EXTENSION_REGEX.test(file.name);

const buildSchema = (invalidUrlMsg: string) =>
  z.object({
    name: z.string().min(2, "Name is required"),
    author: z
      .string()
      .max(128, "Too long")
      .optional()
      .or(z.literal("").optional()),
    description: z
      .string()
      .max(4000, "Too long")
      .optional()
      .or(z.literal("").optional()),
    link: z
      .url({ error: invalidUrlMsg })
      .optional()
      .or(z.literal("").optional()),
    imageFile: z
      .instanceof(File)
      .refine(
        isAllowedImageFile,
        "File must be a valid image (JPEG, PNG, WebP, GIF, or SVG)",
      )
      .refine((file) => {
        // Validate file size (10MB limit)
        const maxSize = 10 * 1024 * 1024; // 10MB in bytes
        return file.size <= maxSize;
      }, "File size must be less than 10MB")
      .optional(),
  });

type FormValues = z.infer<ReturnType<typeof buildSchema>>;

const Inner = React.forwardRef<ModMetadataFormHandle, ModMetadataFormProps>(
  function ModMetadataForm(
    {
      initial,
      title,
      description,
      hideCardChrome = false,
      defaultImageSrc,
      defaultImagePending = false,
      imageNote,
      hideName = false,
    },
    ref,
  ) {
    const { t } = useTranslation();

    const schema = useMemo(() => buildSchema(t("modForm.invalidUrl")), [t]);

    const actualTitle = title || t("modForm.title");
    const actualDescription = description || t("modForm.description");

    const [preview, setPreview] = useState<string | undefined>(undefined);
    const [imgOk, setImgOk] = useState(true);
    const fileRef = useRef<HTMLInputElement>(null);

    const form = useForm<FormValues>({
      resolver: zodResolver(schema),
      defaultValues: {
        name: initial?.name ?? "",
        author: initial?.author ?? t("modForm.unknownAuthor"),
        description: initial?.description ?? "",
        link: initial?.link ?? "",
        imageFile: initial?.imageFile ?? undefined,
      },
    });

    const imageError = form.formState.errors.imageFile?.message;
    const imageErrorId = useId();

    const resolvedDefault = useMemo(
      () =>
        sanitizePreviewUrl(defaultImageSrc ?? undefined) ??
        sanitizePreviewUrl(initial?.imageSrc) ??
        DEFAULT_IMAGE,
      [defaultImageSrc, initial?.imageSrc],
    );
    useEffect(() => {
      const sub = form.watch((_, { name }) => {
        if (name === "imageFile") {
          const f = form.getValues("imageFile") as File | null | undefined;
          if (f instanceof File) {
            const url = URL.createObjectURL(f);
            setPreview(url);
            setImgOk(true);
            return () => URL.revokeObjectURL(url);
          }
          setPreview(resolvedDefault);
          setImgOk(true);
        }
      });
      const initF = form.getValues("imageFile") as File | null | undefined;
      if (initF instanceof File) {
        const url = URL.createObjectURL(initF);
        setPreview(url);
        setImgOk(true);
        return () => URL.revokeObjectURL(url);
      }
      setPreview(resolvedDefault);
      setImgOk(true);
      return () => sub.unsubscribe();
    }, [form, resolvedDefault]);

    const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) {
        form.setValue("imageFile", undefined);
        form.clearErrors("imageFile");
        setPreview(resolvedDefault);
        setImgOk(true);
        return;
      }
      const ok = isAllowedImageFile(file);
      if (!ok) {
        form.setError("imageFile", {
          message: t("addMods.unsupportedImageType"),
        });
        e.currentTarget.value = "";
        return;
      }
      form.setValue("imageFile", file, { shouldValidate: true });
    };

    const clearImage = useCallback(() => {
      form.setValue("imageFile", undefined, { shouldValidate: true });
      setPreview(resolvedDefault);
      setImgOk(true);
      if (fileRef.current) {
        fileRef.current.value = "";
      }
    }, [form, resolvedDefault]);

    useImperativeHandle(
      ref,
      () => ({
        validateAndGet: async () => {
          const valid = await (hideName
            ? form.trigger(["author", "description", "link", "imageFile"])
            : form.trigger());
          if (!valid) {
            return null;
          }
          const values = form.getValues();
          const meta: ModMetadata = {
            name: values.name.trim(),
            author: values.author?.trim() || undefined,
            description: values.description?.trim() || undefined,
            link: values.link?.trim() || undefined,
            imageFile:
              values.imageFile instanceof File ? values.imageFile : null,
            imageSrc: preview && imgOk ? preview : generateFallbackSVG(),
          };
          return meta;
        },
        reset: () => {
          form.reset({
            name: initial?.name ?? "",
            author: initial?.author ?? "Unknown",
            description: initial?.description ?? "",
            link: initial?.link ?? "",
            imageFile: undefined,
          });
          clearImage();
        },
      }),
      [form, preview, imgOk, initial, clearImage, hideName],
    );

    const Body = (
      <div className='grid grid-cols-1 gap-6 md:grid-cols-12'>
        {}
        <div className='md:col-span-4'>
          <div
            className={cn(
              "aspect-video w-full overflow-hidden rounded-md border bg-muted",
              defaultImagePending && "animate-pulse",
            )}>
            <img
              alt={t("modForm.modPreview")}
              className={cn(
                "h-full w-full",
                // Rendered covers frame the whole model, as library cards do.
                defaultImageSrc && preview === resolvedDefault
                  ? "object-contain"
                  : "object-cover",
              )}
              onError={() => {
                setImgOk(false);
                setPreview(generateFallbackSVG());
              }}
              src={preview}
            />
          </div>
          <div className='mt-3 flex items-center gap-2'>
            <input
              aria-describedby={imageError ? imageErrorId : undefined}
              aria-invalid={!!imageError}
              accept='image/*,.png,.jpg,.jpeg,.webp,.gif,.svg'
              className='hidden'
              onChange={handleImageChange}
              ref={fileRef}
              type='file'
            />
            <Button
              aria-describedby={imageError ? imageErrorId : undefined}
              onClick={() => fileRef.current?.click()}
              type='button'>
              Choose image
            </Button>
            <Button onClick={clearImage} type='button' variant='secondary'>
              Use default
            </Button>
          </div>
          {imageError && (
            <InlineMessage
              className='mt-2'
              id={imageErrorId}
              title={imageError}
            />
          )}
          {imageNote && (
            <p className='mt-2 text-muted-foreground text-xs'>{imageNote}</p>
          )}
        </div>

        {}
        <div className='space-y-4 md:col-span-8'>
          {!hideName && (
            <FormField
              control={form.control}
              name='name'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name *</FormLabel>
                  <FormControl>
                    <Input
                      placeholder={t("modForm.modNamePlaceholder")}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
            <FormField
              control={form.control}
              name='author'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Author</FormLabel>
                  <FormControl>
                    <Input
                      placeholder={t("modForm.authorPlaceholder")}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='link'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Link</FormLabel>
                  <FormControl>
                    <Input
                      placeholder={t("ui.placeholders.websiteUrl")}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name='description'
            render={({ field }) => (
              <FormItem>
                <FormLabel>Description</FormLabel>
                <FormControl>
                  <textarea
                    className='w-full rounded-md border bg-background px-3 py-2 text-sm outline-none ring-0 focus-visible:ring-2 focus-visible:ring-ring'
                    placeholder={t("ui.placeholders.shortDescription")}
                    rows={6}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
      </div>
    );

    if (hideCardChrome) {
      return (
        <Form {...form}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
            }}>
            {Body}
          </form>
        </Form>
      );
    }

    return (
      <Card className='w-full border-0 shadow'>
        <CardHeader>
          <CardTitle>{actualTitle}</CardTitle>
          <CardDescription>{actualDescription}</CardDescription>
        </CardHeader>
        <CardContent className='p-0'>
          <Form {...form}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
              }}>
              {Body}
            </form>
          </Form>
        </CardContent>
      </Card>
    );
  },
);

export default Inner;
