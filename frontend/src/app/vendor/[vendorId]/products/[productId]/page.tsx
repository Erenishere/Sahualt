"use client";
import { useFormErrorState } from "@/context/notification-context";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { backendAssetUrl, backendDelete, backendGet, backendPost, backendPostForm, backendPut, BackendRequestError } from "@/services/backend-client";
import { VendorProductReadiness } from "@/components/vendor-product-readiness";
import { VendorHeader } from "@/components/vendor-header";
import { readVendorProductStep, VendorProductSteps, type VendorProductStep } from "@/components/vendor-product-steps";
import { loginUrlFor } from "@/lib/route-policy";
import styles from "./product-detail.module.css";

type Listing = {
  listingId: string;
  listingStatus: string;
  variantCode: string | null;
  variantId: string | null;
  sku: string | null;
  color: string | null;
  size: string | null;
  price: number | null;
  currency: string | null;
  availability: string;
  onHandQuantity: number | null;
  reservedQuantity: number;
  allowCustomerOffers: boolean;
};

type Product = {
  productId: string;
  productName: string;
  description: string;
  productStatus: string;
  listings: Listing[];
  hasMoreListings: boolean;
  categoryId: string | null;
  images: { imageId: string; mimeType: string; width: number | null; height: number | null; isPrimary: boolean; variantId?: string | null }[] | null;
};
type Session = { vendors: { vendorId: string; role: string }[] };
type Category = { categoryId: string; name: string; parentId: string | null };
type Publication = {
  hasCategory: boolean;
  hasActiveImage: boolean;
  hasActiveDefaultVariant: boolean;
  hasCompleteListing: boolean;
  hasRequiredAttributes: boolean;
  hasValidDescription?: boolean;
};

function unfinishedStep(publication: Publication | null): VendorProductStep {
  if (!publication?.hasCategory || publication.hasValidDescription === false) return "basics";
  if (!publication.hasActiveDefaultVariant || !publication.hasCompleteListing) return "price-stock";
  if (!publication.hasActiveImage) return "images";
  if (!publication.hasRequiredAttributes) return "attributes";
  return "review";
}
type AttributeDefinition = {
  key: string;
  displayName: string;
  valueType: string;
  isControlled: boolean;
  valueScope: string;
  requiredForPublication: boolean;
  filterable: boolean;
  options: { key: string; label: string }[];
};
type AttributeValue = {
  attributeKey: string;
  optionKey: string | null;
  displayValue: string | null;
  textValue: string | null;
  numberValue: number | null;
  booleanValue: boolean | null;
  rawValue: string | null;
  provenance: string;
};
type AttributeState = {
  categoryId: string | null;
  definitions: AttributeDefinition[];
  productValues: AttributeValue[];
  variantValues: { variantId: string; values: AttributeValue[] }[];
};
type AttributeInput = {
  attributeKey: string;
  optionKey?: string;
  textValue?: string;
  numberValue?: number;
  booleanValue?: boolean;
  rawValue?: string;
};

function vendorProductImageUrl(vendorId: string, productId: string, imageId: string): string {
  return backendAssetUrl(
    `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}`,
  );
}

function valueSelection(value: AttributeValue): string {
  if (value.optionKey) return value.optionKey;
  if (value.rawValue) return value.rawValue;
  if (value.textValue) return value.textValue;
  if (value.numberValue !== null) return String(value.numberValue);
  return value.booleanValue === null ? "" : String(value.booleanValue);
}

function valueInput(attributeKey: string, value: string, definition: AttributeDefinition): AttributeInput | null {
  if (!value) return null;
  if (definition.options.some((option) => option.key === value))
    return { attributeKey, optionKey: value };
  if (definition.valueType === "number") return { attributeKey, numberValue: Number(value) };
  if (definition.valueType === "boolean") return { attributeKey, booleanValue: value === "true" };
  return definition.isControlled
    ? { attributeKey, rawValue: value }
    : { attributeKey, textValue: value };
}

function attributeLabel(definition: AttributeDefinition, value: string): string {
  return definition.options.find((option) => option.key === value)?.label ?? value;
}

function AttributeControl({ definition, value, onChange }: {
  definition: AttributeDefinition;
  value: string;
  onChange: (value: string) => void;
}) {
  if (definition.options.length > 0) {
    const known = definition.options.some((option) => option.key === value);
    return <select value={value} required={definition.requiredForPublication}
      onChange={(event) => onChange(event.target.value)}>
      <option value="">Select {definition.displayName.toLowerCase()}</option>
      {!known && value && <option value={value}>Unrecognized value: {value}</option>}
      {definition.options.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
    </select>;
  }
  if (definition.valueType === "boolean") {
    return <select value={value} required={definition.requiredForPublication}
      onChange={(event) => onChange(event.target.value)}>
      <option value="">Select {definition.displayName.toLowerCase()}</option>
      <option value="true">Yes</option>
      <option value="false">No</option>
    </select>;
  }
  return <input
    type={definition.valueType === "number" ? "number" : "text"}
    step={definition.valueType === "number" ? "any" : undefined}
    maxLength={definition.valueType === "text" ? 500 : undefined}
    required={definition.requiredForPublication}
    value={value}
    onChange={(event) => onChange(event.target.value)}
  />;
}

function errorMessage(error: unknown): string {
  return error instanceof BackendRequestError ? error.message : "Catalog is unavailable. Please try again.";
}

function availableStock(listing: Listing): string {
  return listing.onHandQuantity === null
    ? "Unknown"
    : String(listing.onHandQuantity - listing.reservedQuantity);
}

function ListingPriceEditor({ vendorId, productId, listing, onSaved }: {
  vendorId: string; productId: string; listing: Listing; onSaved: () => Promise<void>;
}) {
  const [price, setPrice] = useState(listing.price?.toString() ?? "");
  const [currency, setCurrency] = useState(listing.currency ?? "PKR");
  const [allowCustomerOffers, setAllowCustomerOffers] = useState(listing.allowCustomerOffers);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useFormErrorState();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      await backendPut(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/listings/${encodeURIComponent(listing.listingId)}/commercial`, {
        price: Number(price), currency, availability: "unavailable", allowCustomerOffers, preserveAvailability: true,
      });
      await onSaved();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setSaving(false); }
  }

  return <form className={styles.stockForm} onSubmit={save}>
    <label>Listing price
      <input type="number" min="0.01" max="9999999999.99" step="0.01" value={price} onChange={event => setPrice(event.target.value)} required />
    </label>
    <label>Listing currency
      <input type="text" value={currency} onChange={event => setCurrency(event.target.value.toUpperCase())} maxLength={3} pattern="[A-Z]{3}" required />
    </label>
    <label className={styles.check}><input type="checkbox" checked={allowCustomerOffers} onChange={event => setAllowCustomerOffers(event.target.checked)} />Allow customer offers</label>
    <button type="submit" disabled={saving}>{saving ? "Saving price…" : "Save listing price"}</button>
    {error && <span className="sr-only">{error}</span>}
  </form>;
}

function StockEditor({ vendorId, productId, listing, onSaved }: {
  vendorId: string;
  productId: string;
  listing: Listing;
  onSaved: () => Promise<void>;
}) {
  const [unknown, setUnknown] = useState(listing.onHandQuantity === null);
  const [quantity, setQuantity] = useState(listing.onHandQuantity === null ? "" : String(listing.onHandQuantity));
  const [availability, setAvailability] = useState(listing.availability === "unknown" ? "unavailable" : listing.availability);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useFormErrorState();

  useEffect(() => {
    setUnknown(listing.onHandQuantity === null);
    setQuantity(listing.onHandQuantity === null ? "" : String(listing.onHandQuantity));
    setAvailability(listing.availability === "unknown" ? "unavailable" : listing.availability);
  }, [listing.onHandQuantity, listing.availability]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const amount = Number(quantity);
    if (!unknown && (!Number.isInteger(amount) || amount < listing.reservedQuantity || amount > 1_000_000)) {
      setError(`Enter a whole quantity from ${listing.reservedQuantity} to 1,000,000, or mark stock unknown.`);
      return;
    }
    if (!unknown && amount === 0 && availability === "in_stock") {
      setError("Zero stock cannot be marked in stock.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await backendPut(
        `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/listings/${encodeURIComponent(listing.listingId)}/stock`,
        { onHandQuantity: unknown ? null : amount, availability },
      );
      await onSaved();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  return <form className={styles.stockForm} onSubmit={save}>
    <strong>{[listing.color, listing.size, listing.variantCode].filter(Boolean).join(" · ") || "Variant"}</strong>
    <p>Listing <code>{listing.listingId}</code></p>
    <p>Reserved: {listing.reservedQuantity}. Stock cannot be set below reservations.</p>
    <div className={styles.formGrid}>
      <label>On-hand quantity
        <input type="number" min={listing.reservedQuantity} max={1000000} step="1" required={!unknown}
          disabled={unknown} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
      </label>
      <label>Availability
        <select value={availability} onChange={(event) => setAvailability(event.target.value)}>
          <option value="in_stock">In stock</option>
          <option value="out_of_stock">Out of stock</option>
          <option value="preorder">Preorder</option>
          <option value="unavailable">Unavailable</option>
        </select>
      </label>
    </div>
    <label className={styles.stockUnknown}>
      <input type="checkbox" checked={unknown} onChange={(event) => setUnknown(event.target.checked)} />
      Stock quantity is unknown
    </label>
    <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save stock"}</button>
    {error && <span className="sr-only">{error}</span>}
  </form>;
}

export default function VendorProductPage() {
  const params = useParams<{ vendorId: string; productId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const vendorId = params.vendorId;
  const productId = params.productId;
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [canPublish, setCanPublish] = useState(false);
  const [publication, setPublication] = useState<Publication | null>(null);
  const [publicationError, setPublicationError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const [attributeState, setAttributeState] = useState<AttributeState | null>(null);
  const [attributeValuesLoaded, setAttributeValuesLoaded] = useState(false);
  const [productAttributeValues, setProductAttributeValues] = useState<Record<string, string>>({});
  const [variantAttributeValues, setVariantAttributeValues] = useState<Record<string, Record<string, string>>>({});
  const [savingAttributes, setSavingAttributes] = useState(false);
  const [attributeError, setAttributeError] = useState("");
  const [variantCode, setVariantCode] = useState("");
  const [sku, setSku] = useState("");
  const [variantColor, setVariantColor] = useState("");
  const [variantSize, setVariantSize] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("PKR");
  const [availability, setAvailability] = useState("in_stock");
  const [stockQuantity, setStockQuantity] = useState("");
  const [allowCustomerOffers, setAllowCustomerOffers] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useFormErrorState();
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageToRemove, setImageToRemove] = useState<string | null>(null);
  const [updatingImages, setUpdatingImages] = useState(false);
  const [galleryError, setGalleryError] = useState("");
  const [imageError, setImageError] = useFormErrorState();
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const currentStep = readVendorProductStep(searchParams.get("step")) ?? unfinishedStep(publication);
  const guided = canEdit && product?.productStatus === "draft";
  const writing = savingCategory || savingAttributes || saving || uploadingImage || updatingImages || publishing;
  const categorySaved = Boolean(product?.categoryId && product.categoryId === categoryId);
  const gallery = product?.images?.filter(image => !image.variantId) ?? [];
  const stepHref = (step: VendorProductStep) => `/vendor/${encodeURIComponent(vendorId)}/products/${encodeURIComponent(productId)}?step=${step}`;

  function continueTo(step: VendorProductStep) {
    router.replace(stepHref(step), { scroll: false });
  }

  useEffect(() => {
    if (guided) stepHeading.current?.focus({ preventScroll: true });
  }, [currentStep, guided]);

  useEffect(() => {
    if (!imageFile) { setImagePreviewUrl(null); return; }
    const url = URL.createObjectURL(imageFile);
    setImagePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  useEffect(() => {
    let active = true;
    setCanEdit(false);
    setCanPublish(false);
    backendGet<Session>("/api/v1/auth/me")
      .then((session) => {
        if (!active) return;
        const role = session.vendors.find((vendor) => vendor.vendorId === vendorId)?.role;
        setCanEdit(role === "owner" || role === "manager" || role === "staff");
        setCanPublish(role === "owner" || role === "manager");
      })
      .catch(() => { if (active) { setCanEdit(false); setCanPublish(false); } });
    backendGet<Product>(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}`)
      .then((result) => {
        if (!active) return;
        setProduct(result);
        setCategoryId(result.categoryId ?? "");
        setName(result.productName);
        setDescription(result.description);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof BackendRequestError) {
          if (reason.status === 401) {
            router.replace(loginUrlFor(window.location.pathname + window.location.search));
            return;
          }
          setError(reason.message);
        } else {
          setError("Product details are unavailable. Please try again.");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    backendGet<Category[]>(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/categories`)
      .then((result) => { if (active) setCategories(result); })
      .catch((reason: unknown) => { if (active) setCategoryError(errorMessage(reason)); });
    backendGet<AttributeState>("/api/v1/vendors/" + encodeURIComponent(vendorId) +
      "/catalog/products/" + encodeURIComponent(productId) + "/attributes")
      .then((result) => { if (active) applyAttributeState(result); })
      .catch((reason: unknown) => { if (active) setAttributeError(errorMessage(reason)); });
    backendGet<Publication>(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/publication`)
      .then((result) => { if (active) setPublication(result); })
      .catch((reason: unknown) => { if (active) setPublicationError(errorMessage(reason)); });
    return () => { active = false; };
  }, [vendorId, productId, router]);

  useEffect(() => {
    if (!categoryId) {
      setAttributeState((current) => current ? { ...current, categoryId: null, definitions: [] } : current);
      return;
    }
    let active = true;
    backendGet<AttributeDefinition[]>(
      "/api/v1/catalog/categories/" + encodeURIComponent(categoryId) + "/attributes",
    )
      .then((definitions) => {
        if (active) setAttributeState((current) => ({
          categoryId,
          definitions,
          productValues: current?.productValues ?? [],
          variantValues: current?.variantValues ?? [],
        }));
      })
      .catch((reason: unknown) => { if (active) setAttributeError(errorMessage(reason)); });
    return () => { active = false; };
  }, [categoryId]);

  function applyAttributeState(result: AttributeState) {
    setAttributeValuesLoaded(true);
    setAttributeState(result);
    setProductAttributeValues(Object.fromEntries(
      result.productValues.map((value) => [value.attributeKey, valueSelection(value)]),
    ));
    setVariantAttributeValues(Object.fromEntries(result.variantValues.map((variant) => [
      variant.variantId,
      Object.fromEntries(variant.values.map((value) => [value.attributeKey, valueSelection(value)])),
    ])));
  }

  async function refreshProduct() {
    const base = `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}`;
    const [updated, facts] = await Promise.all([
      backendGet<Product>(base), backendGet<Publication>(`${base}/publication`),
    ]);
    setProduct(updated);
    setPublication(facts);
    applyAttributeState(await backendGet<AttributeState>(
      "/api/v1/vendors/" + encodeURIComponent(vendorId) + "/catalog/products/" +
      encodeURIComponent(productId) + "/attributes",
    ));
  }

  function buildAttributeInput(values: Record<string, string>, scope: "product" | "variant"): AttributeInput[] {
    const definitions = new Map((attributeState?.definitions ?? []).map((definition) => [definition.key, definition]));
    return Object.entries(values).flatMap(([key, selected]) => {
      const definition = definitions.get(key);
      if (!definition || (definition.valueScope !== scope && definition.valueScope !== "either")) return [];
      const value = valueInput(key, selected, definition);
      return value ? [value] : [];
    });
  }

  function setVariantAttribute(variantId: string, key: string, value: string) {
    setVariantAttributeValues((current) => ({
      ...current,
      [variantId]: { ...(current[variantId] ?? {}), [key]: value },
    }));
  }

  async function saveAttributes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingAttributes) return;
    if (!attributeValuesLoaded) return;
    if (!categorySaved) {
      setAttributeError("Save the selected category before saving its attributes.");
      return;
    }
    setSavingAttributes(true);
    setAttributeError("");
    try {
      const variants = Object.entries(variantAttributeValues).map(([variantId, values]) => ({
        variantId,
        values: buildAttributeInput(values, "variant"),
      }));
      await backendPut(
        "/api/v1/vendors/" + encodeURIComponent(vendorId) + "/catalog/products/" +
        encodeURIComponent(productId) + "/attributes",
        { productValues: buildAttributeInput(productAttributeValues, "product"), variantValues: variants },
      );
      await refreshProduct();
      continueTo("review");
    } catch (reason) {
      setAttributeError(errorMessage(reason));
    } finally {
      setSavingAttributes(false);
    }
  }

  async function saveBasics(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!categoryId || !name.trim() || !description.trim() || savingCategory) return;
    setSavingCategory(true);
    setCategoryError("");
    try {
      await backendPut(
        `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/category`,
        { categoryId, name: name.trim(), description: description.trim() },
      );
      await refreshProduct();
      continueTo("price-stock");
    } catch (reason) {
      setCategoryError(errorMessage(reason));
    } finally {
      setSavingCategory(false);
    }
  }

  async function createVariant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(price);
    if (saving || !variantCode.trim() || !Number.isFinite(amount) || amount <= 0) return;
    if (!attributeValuesLoaded) {
      setSaveError("Wait for the current product attributes to load, then retry.");
      return;
    }
    if (!categorySaved) {
      setSaveError("Save the selected category before adding variants.");
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      await backendPost<{ variantId: string; listingId: string }>(
        `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/variants`,
        {
          variantCode: variantCode.trim(), price: amount, currency, availability,
          sku: sku.trim() || null, allowCustomerOffers,
          color: variantColor || null, size: variantSize || null,
          onHandQuantity: stockQuantity === "" ? null : Number(stockQuantity),
        },
      );
      setVariantCode("");
      setSku("");
      setPrice("");
      setStockQuantity("");
      await refreshProduct();
    } catch (reason) {
      setSaveError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  async function uploadImage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!imageFile || uploadingImage) return;
    if (imageFile.size > 5 * 1024 * 1024) {
      setImageError("Choose a JPEG or PNG image no larger than 5 MB.");
      return;
    }
    setUploadingImage(true);
    setImageError("");
    try {
      const form = new FormData();
      form.append("image", imageFile);
      await backendPostForm(
        `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/images`,
        form,
      );
      setImageFile(null);
      if (imageInput.current) imageInput.current.value = "";
      await refreshProduct();
    } catch (reason) {
      setImageError(errorMessage(reason));
    } finally {
      setUploadingImage(false);
    }
  }

  async function removeImage() {
    if (!imageToRemove || writing) return;
    setUpdatingImages(true);
    setGalleryError("");
    try {
      await backendDelete(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageToRemove)}`);
      setImageToRemove(null);
      await refreshProduct();
    } catch (reason) { setGalleryError(errorMessage(reason)); }
    finally { setUpdatingImages(false); }
  }

  async function moveImage(imageId: string, offset: -1 | 1) {
    const index = gallery.findIndex(image => image.imageId === imageId);
    const destination = index + offset;
    if (writing || index < 0 || destination < 0 || destination >= gallery.length) return;
    const imageIds = gallery.map(image => image.imageId);
    imageIds.splice(index, 1);
    imageIds.splice(destination, 0, imageId);
    setUpdatingImages(true);
    setGalleryError("");
    try {
      await backendPut(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/images/order`, { imageIds });
      await refreshProduct();
    } catch (reason) {
      setGalleryError(errorMessage(reason));
      if (reason instanceof BackendRequestError && reason.status === 409) await refreshProduct().catch(() => {});
    } finally { setUpdatingImages(false); }
  }

  async function publishProduct() {
    if (publishing || !canPublish) return;
    setPublishing(true);
    setPublicationError("");
    try {
      await backendPost(
        `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/publish`,
      );
      await refreshProduct();
    } catch (reason) {
      setPublicationError(errorMessage(reason));
    } finally {
      setPublishing(false);
    }
  }

  return <main className={styles.page}>
    <VendorHeader />
    <section className={styles.panel}>
      <Link className={styles.back} href="/vendor/catalog">← Back to catalog</Link>
      {loading ? <p role="status">Loading product details…</p> : error ? (
        <div role="alert" className={styles.error}>
          <p>{error}</p>
          <Link href="/vendor/catalog">Back to catalog</Link>
        </div>
      ) : product ? <>
        <p className={styles.eyebrow}>Authorized vendor catalog</p>
        <h1>{product.productName}</h1>
        <p className={styles.status}>Product status: <strong>{product.productStatus}</strong></p>
        {!guided && <p>{product.description}</p>}
        {guided && <VendorProductSteps current={currentStep} href={stepHref} disabled={writing} />}
        {(!guided || currentStep === "review") && <VendorProductReadiness vendorId={vendorId} productId={productId} canPublish={canPublish}
          key={`${productId}:${product.productStatus}`}
          onStatusChange={status => setProduct(current => current ? { ...current, productStatus: status } : current)} />}
        {guided && currentStep === "basics" && <form className={styles.editForm} onSubmit={saveBasics}>
          <h2 ref={stepHeading} tabIndex={-1}>Basics</h2>
          <label>Product name
            <input type="text" value={name} onChange={event => setName(event.target.value)} maxLength={200} required />
          </label>
          <div className={styles.field}>
            <label htmlFor="draft-product-description">Description</label>
            <textarea id="draft-product-description" value={description} onChange={event => setDescription(event.target.value)} aria-describedby="description-hint"
              maxLength={5000} rows={4} required />
          </div>
          <p id="description-hint">Publication requires 120–500 characters. Current length: {[...description.trim()].length}.</p>
          {categories.length === 0 ? <p>No active categories are available.</p> : <>
            <label>Product category
              <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required>
                <option value="">Select a category</option>
                {categories.map((category) => <option key={category.categoryId} value={category.categoryId}>
                  {category.parentId ? "↳ " : ""}{category.name}
                </option>)}
              </select>
            </label>
            {product.categoryId && !categorySaved && <p>Changing category clears the saved category and variant attributes.</p>}
            <button type="submit" disabled={savingCategory || !categoryId || !name.trim() || !description.trim()}>
              {savingCategory ? "Saving…" : "Save basics and continue"}
            </button>
          </>}
          {categoryError && <p className={styles.error} role="alert">{categoryError}</p>}
        </form>}
        {guided && currentStep === "attributes" && <form className={styles.editForm} onSubmit={saveAttributes}>
          <h2 ref={stepHeading} tabIndex={-1}>Category attributes</h2>
          <p>These details help shoppers filter the catalog. An asterisk marks a required publication field.</p>
          {!categorySaved && <p role="status"><Link href={stepHref("basics")}>Save a category in Basics</Link> to load its attributes.</p>}
          {categorySaved && !attributeState && !attributeError && <p role="status">Loading attributes…</p>}
          {attributeState?.definitions.filter((definition) => definition.valueScope !== "variant").map((definition) => {
            const selected = productAttributeValues[definition.key] ?? "";
            return <label key={definition.key}>{definition.displayName}{definition.requiredForPublication ? " *" : ""}
              <AttributeControl definition={definition} value={selected}
                onChange={(value) => setProductAttributeValues((current) => ({
                  ...current, [definition.key]: value,
                }))} />
            </label>;
          })}
          <h3>Variant attributes</h3>
          {attributeState?.variantValues.length === 0 && <p><Link href={stepHref("price-stock")}>Add a variant in Price and stock</Link> to set its attributes.</p>}
          {attributeState?.variantValues.map((variant, index) => <fieldset key={variant.variantId}>
            <legend>{product.listings.find(listing => listing.variantId === variant.variantId)?.variantCode ?? `Variant ${index + 1}`}</legend>
            {attributeState.definitions.filter((definition) => definition.valueScope !== "product").map((definition) => {
              const selected = variantAttributeValues[variant.variantId]?.[definition.key] ?? "";
              return <label key={definition.key}>{definition.displayName}{definition.requiredForPublication ? " *" : ""}
                <AttributeControl definition={definition} value={selected}
                  onChange={(value) => setVariantAttribute(
                    variant.variantId, definition.key, value,
                  )} />
              </label>;
            })}
          </fieldset>)}
          <button type="submit" disabled={savingAttributes || !categorySaved || !attributeValuesLoaded}>
            {savingAttributes ? "Saving attributes…" : "Save attributes and continue"}
          </button>
          {attributeError && <p className={styles.error} role="alert">{attributeError}</p>}
        </form>}
        {(!guided || currentStep === "review") && <section className={styles.publication} aria-label="Customer preview">
          <h2 ref={currentStep === "review" ? stepHeading : undefined} tabIndex={-1}>Customer preview</h2>
          {(product.images?.length ?? 0) > 0 && <div className={styles.images}>
            {product.images?.map((image) => <img
              key={image.imageId}
              src={vendorProductImageUrl(vendorId, productId, image.imageId)}
              alt={product.productName}
            />)}
          </div>}
          <h3>{product.productName}</h3>
          <p>{product.description}</p>
          <ul>
            {attributeState?.definitions.filter((definition) => definition.valueScope !== "variant")
              .filter((definition) => productAttributeValues[definition.key])
              .map((definition) => <li key={definition.key}>
                {definition.displayName}: {attributeLabel(definition, productAttributeValues[definition.key])}
              </li>)}
            {attributeState?.variantValues.map((variant, index) => {
              const values = variantAttributeValues[variant.variantId] ?? {};
              const labels = attributeState.definitions.filter((definition) =>
                definition.valueScope !== "product" && values[definition.key],
              ).map((definition) => attributeLabel(definition, values[definition.key]));
              return labels.length > 0
                ? <li key={variant.variantId}>Variant {index + 1}: {labels.join(" · ")}</li>
                : null;
            })}
          </ul>
        </section>}
        {guided && currentStep === "price-stock" && <form className={styles.editForm} onSubmit={createVariant}>
          <h2 ref={stepHeading} tabIndex={-1}>Price and stock</h2>
          <p>Add a sellable variant and its price. Each variant can have its own stock.</p>
          {!categorySaved && <p><Link href={stepHref("basics")}>Save a category in Basics</Link> before adding variants.</p>}
          <div className={styles.formGrid}>
            <label>Variant code
              <input type="text" value={variantCode} onChange={(event) => setVariantCode(event.target.value)} maxLength={80} required placeholder="e.g. black-medium" />
            </label>
            <label>SKU (optional)
              <input type="text" value={sku} onChange={event => setSku(event.target.value)} maxLength={200} />
            </label>
            {attributeState?.definitions.find((definition) => definition.key === "color") && <label>Color
              <select value={variantColor} required onChange={(event) => setVariantColor(event.target.value)}>
                <option value="">Select color</option>
                {attributeState.definitions.find((definition) => definition.key === "color")?.options.map((option) =>
                  <option key={option.key} value={option.key}>{option.label}</option>)}
              </select>
            </label>}
            {attributeState?.definitions.find((definition) => definition.key === "size") && <label>Size
              <select value={variantSize} required onChange={(event) => setVariantSize(event.target.value)}>
                <option value="">Select size</option>
                {attributeState.definitions.find((definition) => definition.key === "size")?.options.map((option) =>
                  <option key={option.key} value={option.key}>{option.label}</option>)}
              </select>
            </label>}
            <label>Price
              <input type="number" min="0.01" max="9999999999.99" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} required />
            </label>
            <label>On-hand stock (leave blank if unknown)
              <input type="number" min="0" max="1000000" step="1" value={stockQuantity}
                onChange={(event) => setStockQuantity(event.target.value)} />
            </label>
            <label>Currency
              <input type="text" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} maxLength={3} pattern="[A-Z]{3}" required />
            </label>
            <label>Availability
              <select value={availability} onChange={(event) => setAvailability(event.target.value)}>
                <option value="in_stock">In stock</option>
                <option value="out_of_stock">Out of stock</option>
                <option value="preorder">Preorder</option>
                <option value="unavailable">Unavailable</option>
              </select>
            </label>
          </div>
          <label className={styles.check}><input type="checkbox" checked={allowCustomerOffers} onChange={event => setAllowCustomerOffers(event.target.checked)} />Allow customer offers for this listing</label>
          <button type="submit" disabled={saving || !categorySaved || !attributeValuesLoaded || !variantCode.trim() || !price}>{saving ? "Saving…" : "Add draft listing"}</button>
          {saveError && <span className="sr-only">{saveError}</span>}
        </form>}
        {guided && currentStep === "images" && <form className={styles.editForm} onSubmit={uploadImage}>
          <h2 ref={stepHeading} tabIndex={-1}>Images</h2>
          <p>Upload up to five JPEG or PNG images, up to 5 MB each. The first gallery image is the cover.</p>
          <label>Choose image
            <input ref={imageInput} type="file" accept="image/jpeg,image/png" onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              setImageFile(file);
              setImageError("");
            }} required={!imageFile} />
          </label>
          {imagePreviewUrl && <div className={styles.images}>
            <img src={imagePreviewUrl} alt="Selected product image" />
          </div>}
          <button type="submit" disabled={writing || !imageFile || (product.images?.length ?? 0) >= 5}>
            {uploadingImage ? "Uploading…" : "Upload image"}
          </button>
          {imageError && <span className="sr-only">{imageError}</span>}
        </form>}
        {(!guided || currentStep === "images") && (product.images?.length ?? 0) > 0 && <section className={styles.images} aria-label="Product images">
          {product.images?.map((image, index) => <div key={image.imageId} className={styles.imageItem}>
            <img src={vendorProductImageUrl(vendorId, productId, image.imageId)} alt={`${product.productName} ${index + 1}`} />
            {guided && !image.variantId && <div className={styles.imageActions}>
              <span>{index === 0 ? "Cover photo" : `Image ${index + 1}`}</span>
              {gallery.length > 1 && <>
                <button type="button" aria-label={`Move image ${index + 1} earlier`} aria-disabled={writing || index === 0}
                  onClick={() => void moveImage(image.imageId, -1)}>Move earlier</button>
                <button type="button" aria-label={`Move image ${index + 1} later`} aria-disabled={writing || index >= gallery.length - 1}
                  onClick={() => void moveImage(image.imageId, 1)}>Move later</button>
              </>}
            </div>}
            {guided && (imageToRemove === image.imageId ? <div role="group" aria-label={`Confirm removal of image ${index + 1}`}>
              <button type="button" onClick={() => void removeImage()} disabled={writing}>Confirm removal</button>
              <button type="button" onClick={() => setImageToRemove(null)} disabled={writing}>Cancel</button>
            </div> : <button type="button" onClick={() => setImageToRemove(image.imageId)} disabled={writing}>Remove image {index + 1}</button>)}
          </div>)}
          {galleryError && <p className={styles.error} role="alert">{galleryError}</p>}
        </section>}
        {guided && currentStep === "images" && (product.images?.length ?? 0) > 0 &&
          <Link className={styles.continue} href={stepHref("attributes")} scroll={false}>Continue to category attributes</Link>}
        {(!guided || currentStep === "review") && <section className={styles.publication} aria-label="Publication requirements">
          <h2>Publication checklist</h2>
          {publication ? <ul>
            <li>{publication.hasCategory ? "✓" : "○"} {guided && !publication.hasCategory ? <Link href={stepHref("basics")}>Select an active category</Link> : "Active category"}</li>
            <li>{publication.hasActiveImage ? "✓" : "○"} {guided && !publication.hasActiveImage ? <Link href={stepHref("images")}>Add a product image</Link> : "Product image"}</li>
            <li>{publication.hasActiveDefaultVariant ? "✓" : "○"} {guided && !publication.hasActiveDefaultVariant ? <Link href={stepHref("price-stock")}>Add a variant</Link> : "Active default variant"}</li>
            <li>{publication.hasCompleteListing ? "✓" : "○"} {guided && !publication.hasCompleteListing ? <Link href={stepHref("price-stock")}>Confirm price, currency, and stock</Link> : "Listing with price, currency, and confirmed stock"}</li>
            <li>{publication.hasRequiredAttributes ? "✓" : "○"} {guided && !publication.hasRequiredAttributes ? <Link href={stepHref("attributes")}>Complete the required category attributes</Link> : "Required category attributes"}</li>
            {publication.hasValidDescription !== undefined && (
              <li>{publication.hasValidDescription ? "✓" : "○"} {guided && !publication.hasValidDescription ? <Link href={stepHref("basics")}>Write a description of 120–500 characters</Link> : "Description between 120 and 500 characters"}</li>
            )}
          </ul> : <p>Checking publication requirements…</p>}
          {canPublish && product.productStatus === "draft" && <button
            type="button"
            disabled={publishing || !publication || !publication.hasCategory || !publication.hasActiveImage ||
              !publication.hasActiveDefaultVariant || !publication.hasCompleteListing || !publication.hasRequiredAttributes ||
              publication.hasValidDescription === false}
            onClick={publishProduct}
          >{publishing ? "Publishing…" : "Publish product"}</button>}
          {guided && !canPublish && <p>A store owner or manager can publish this draft.</p>}
          {publicationError && <p className={styles.error} role="alert">{publicationError}</p>}
        </section>}
        {(!guided || currentStep === "price-stock" || currentStep === "review") && <>
        <h2>Listings</h2>
        {product.listings.length === 0 ? <p>No current listings for this product.</p> : <>
          <div className={styles.tableWrap}><table>
            <thead><tr><th>Variant</th><th>Listing</th><th>Status</th><th>Price</th><th>Availability</th><th>Available stock</th></tr></thead>
            <tbody>{product.listings.map((listing) => <tr key={listing.listingId}>
              <td>{[listing.color, listing.size, listing.variantCode].filter(Boolean).join(" · ") || "Variant"}{listing.sku && <small className={styles.sku}>SKU {listing.sku}</small>}</td>
              <td><code>{listing.listingId}</code></td>
              <td>{listing.listingStatus}</td>
              <td>{listing.price === null || listing.currency === null ? "Unknown" : `${listing.currency} ${listing.price.toLocaleString()}`}</td>
              <td>{listing.availability}</td>
              <td>{availableStock(listing)}</td>
            </tr>)}</tbody>
          </table></div>
          {product.hasMoreListings && <p>Showing the first 50 listings.</p>}
          {canEdit && (!guided || currentStep === "price-stock") && <section className={styles.stockEditors} aria-label="Update listing stock">
            <h2>Update stock and availability</h2>
            {product.listings.map((listing) => guided ? <details key={listing.listingId} className={styles.listingEditor}>
              <summary>Manage {listing.variantCode ?? "listing"}</summary>
              <ListingPriceEditor key={`${listing.listingId}:${listing.price}:${listing.currency}:${listing.allowCustomerOffers}`}
                vendorId={vendorId} productId={productId} listing={listing} onSaved={refreshProduct} />
              <StockEditor vendorId={vendorId} productId={productId} listing={listing} onSaved={refreshProduct} />
            </details> : <StockEditor key={listing.listingId}
              vendorId={vendorId} productId={productId} listing={listing} onSaved={refreshProduct} />)}
          </section>}
        </>}
        <p className={styles.note}>Stock marked unknown has not been reported; it is not zero.</p>
        {guided && currentStep === "price-stock" && product.listings.length > 0 &&
          <Link className={styles.continue} href={stepHref("images")} scroll={false}>Continue to images</Link>}
        </>}
      </> : null}
    </section>
  </main>;
}
