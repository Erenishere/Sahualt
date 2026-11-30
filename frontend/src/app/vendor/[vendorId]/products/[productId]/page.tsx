"use client";
import { useFormErrorState } from "@/context/notification-context";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { backendAssetUrl, backendGet, backendPost, backendPostForm, backendPut, BackendRequestError } from "@/services/backend-client";
import { VendorProductReadiness } from "@/components/vendor-product-readiness";
import { VendorHeader } from "@/components/vendor-header";
import { loginUrlFor } from "@/lib/route-policy";
import styles from "./product-detail.module.css";

type Listing = {
  listingId: string;
  listingStatus: string;
  variantCode: string | null;
  color: string | null;
  size: string | null;
  price: number | null;
  currency: string | null;
  availability: string;
  onHandQuantity: number | null;
  reservedQuantity: number;
};

type Product = {
  productId: string;
  productName: string;
  description: string;
  productStatus: string;
  listings: Listing[];
  hasMoreListings: boolean;
  categoryId: string | null;
  images: { imageId: string; mimeType: string; width: number | null; height: number | null; isPrimary: boolean }[] | null;
};
type Session = { vendors: { vendorId: string; role: string }[] };
type Category = { categoryId: string; name: string; parentId: string | null };
type Publication = {
  hasCategory: boolean;
  hasActiveImage: boolean;
  hasActiveDefaultVariant: boolean;
  hasCompleteListing: boolean;
  hasRequiredAttributes: boolean;
};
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
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const [attributeState, setAttributeState] = useState<AttributeState | null>(null);
  const [attributeValuesLoaded, setAttributeValuesLoaded] = useState(false);
  const [productAttributeValues, setProductAttributeValues] = useState<Record<string, string>>({});
  const [variantAttributeValues, setVariantAttributeValues] = useState<Record<string, Record<string, string>>>({});
  const [savingAttributes, setSavingAttributes] = useState(false);
  const [attributeError, setAttributeError] = useState("");
  const [variantCode, setVariantCode] = useState("");
  const [variantColor, setVariantColor] = useState("");
  const [variantSize, setVariantSize] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("PKR");
  const [availability, setAvailability] = useState("in_stock");
  const [stockQuantity, setStockQuantity] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useFormErrorState();
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageError, setImageError] = useFormErrorState();
  const categorySaved = Boolean(product?.categoryId && product.categoryId === categoryId);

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

  async function refreshAttributes(): Promise<AttributeState> {
    const result = await backendGet<AttributeState>(
      "/api/v1/vendors/" + encodeURIComponent(vendorId) + "/catalog/products/" +
      encodeURIComponent(productId) + "/attributes",
    );
    applyAttributeState(result);
    return result;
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
    } catch (reason) {
      setAttributeError(errorMessage(reason));
    } finally {
      setSavingAttributes(false);
    }
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!categoryId || savingCategory) return;
    setSavingCategory(true);
    setCategoryError("");
    try {
      await backendPut(
        `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/category`,
        { categoryId },
      );
      await refreshProduct();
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
      const created = await backendPost<{ variantId: string; listingId: string }>(
        `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}/variants`,
        {
          variantCode: variantCode.trim(), price: amount, currency, availability,
          color: variantColor || null, size: variantSize || null,
          onHandQuantity: stockQuantity === "" ? null : Number(stockQuantity),
        },
      );
      const current = await refreshAttributes();
      const definitions = new Map(current.definitions.map((definition) => [definition.key, definition]));
      const productValues = buildAttributeInput(productAttributeValues, "product");
      const variantSelections = {
        ...variantAttributeValues,
        [created.variantId]: {
          ...(variantAttributeValues[created.variantId] ?? {}),
          ...(variantColor ? { color: variantColor } : {}),
          ...(variantSize ? { size: variantSize } : {}),
        },
      };
      const variantValues = Object.entries(variantSelections).map(([variantId, values]) => ({
        variantId,
        values: Object.entries(values).flatMap(([key, selected]) => {
          const definition = definitions.get(key);
          if (!definition || definition.valueScope === "product") return [];
          const value = valueInput(key, selected, definition);
          return value ? [value] : [];
        }),
      }));
      await backendPut(
        "/api/v1/vendors/" + encodeURIComponent(vendorId) + "/catalog/products/" +
        encodeURIComponent(productId) + "/attributes",
        { productValues, variantValues },
      );
      await refreshProduct();
      setVariantCode("");
      setPrice("");
      setStockQuantity("");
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
      await refreshProduct();
      setImageFile(null);
      setImagePreviewUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
    } catch (reason) {
      setImageError(errorMessage(reason));
    } finally {
      setUploadingImage(false);
    }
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
        <p>{product.description}</p>
        <VendorProductReadiness vendorId={vendorId} productId={productId} canPublish={canPublish}
          onStatusChange={status => setProduct(current => current ? { ...current, productStatus: status } : current)} />
        {canEdit && product.productStatus === "draft" && <form className={styles.editForm} onSubmit={saveCategory}>
          <h2>Category</h2>
          <p>Select an active category for this product.</p>
          {categories.length === 0 ? <p>No active categories are available.</p> : <>
            <label>Product category
              <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required>
                <option value="">Select a category</option>
                {categories.map((category) => <option key={category.categoryId} value={category.categoryId}>
                  {category.parentId ? "↳ " : ""}{category.name}
                </option>)}
              </select>
            </label>
            <button type="submit" disabled={savingCategory || !categoryId}>
              {savingCategory ? "Saving…" : "Save category"}
            </button>
          </>}
          {categoryError && <p className={styles.error} role="alert">{categoryError}</p>}
        </form>}
        {canEdit && product.productStatus === "draft" && categoryId && attributeState && <form className={styles.editForm} onSubmit={saveAttributes}>
          <h2>Category-specific details</h2>
          <p>Choose the details that describe this product. Controlled values keep customer filters consistent.</p>
          {!categorySaved && <p role="status">Save the selected category above to enable attribute saving.</p>}
          {attributeState.definitions.filter((definition) => definition.valueScope !== "variant").map((definition) => {
            const selected = productAttributeValues[definition.key] ?? "";
            return <label key={definition.key}>{definition.displayName}{definition.requiredForPublication ? " *" : ""}
              <AttributeControl definition={definition} value={selected}
                onChange={(value) => setProductAttributeValues((current) => ({
                  ...current, [definition.key]: value,
                }))} />
            </label>;
          })}
          <h3>Variant attributes</h3>
          {attributeState.variantValues.length === 0 && <p>Add variants below, then set their size and color here.</p>}
          {attributeState.variantValues.map((variant, index) => <fieldset key={variant.variantId}>
            <legend>Variant {index + 1}</legend>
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
            {savingAttributes ? "Saving details…" : "Save product details"}
          </button>
          {attributeError && <p className={styles.error} role="alert">{attributeError}</p>}
        </form>}
        {attributeState && <section className={styles.publication} aria-label="Customer preview">
          <h2>Customer preview</h2>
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
            {attributeState.definitions.filter((definition) => definition.valueScope !== "variant")
              .filter((definition) => productAttributeValues[definition.key])
              .map((definition) => <li key={definition.key}>
                {definition.displayName}: {attributeLabel(definition, productAttributeValues[definition.key])}
              </li>)}
            {attributeState.variantValues.map((variant, index) => {
              const values = variantAttributeValues[variant.variantId] ?? {};
              const labels = attributeState.definitions.filter((definition) =>
                definition.valueScope !== "product" && values[definition.key],
              ).map((definition) => attributeLabel(definition, values[definition.key]));
              return labels.length > 0
                ? <li key={variant.variantId}>Variant {index + 1}: {labels.join(" · ")}</li>
                : null;
            })}
          </ul>
          <p>Listing prices and stock are shown below.</p>
        </section>}
        {canEdit && product.productStatus === "draft" && <form className={styles.editForm} onSubmit={createVariant}>
          <h2>Add a variant and draft listing</h2>
          <p>Set the sellable option and its proposed price. The listing stays a draft until publication is available.</p>
          <div className={styles.formGrid}>
            <label>Variant code
              <input value={variantCode} onChange={(event) => setVariantCode(event.target.value)} maxLength={80} required placeholder="e.g. black-medium" />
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
              <input value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} maxLength={3} pattern="[A-Z]{3}" required />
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
          <button type="submit" disabled={saving || !categorySaved || !attributeValuesLoaded || !variantCode.trim() || !price}>{saving ? "Saving…" : "Add draft listing"}</button>
          {saveError && <span className="sr-only">{saveError}</span>}
        </form>}
        {canEdit && product.productStatus === "draft" && <form className={styles.editForm} onSubmit={uploadImage}>
          <h2>Product image</h2>
          <p>Upload a JPEG or PNG image up to 5 MB. Images are stored in private catalog storage.</p>
          <label>Choose image
            <input type="file" accept="image/jpeg,image/png" onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              setImageFile(file);
              setImageError("");
              setImagePreviewUrl((current) => {
                if (current) URL.revokeObjectURL(current);
                return file ? URL.createObjectURL(file) : null;
              });
            }} required />
          </label>
          {imagePreviewUrl && <div className={styles.images}>
            <img src={imagePreviewUrl} alt="Selected product image" />
          </div>}
          <button type="submit" disabled={uploadingImage || !imageFile}>
            {uploadingImage ? "Uploading…" : "Upload image"}
          </button>
          {imageError && <span className="sr-only">{imageError}</span>}
        </form>}
        {(product.images?.length ?? 0) > 0 && <section className={styles.images} aria-label="Product images">
          {product.images?.map((image) => <img
            key={image.imageId}
            src={vendorProductImageUrl(vendorId, productId, image.imageId)}
            alt={product.productName}
          />)}
        </section>}
        <section className={styles.publication} aria-label="Publication requirements">
          <h2>Publication checklist</h2>
          {publication ? <ul>
            <li>{publication.hasCategory ? "✓" : "○"} Active category</li>
            <li>{publication.hasActiveImage ? "✓" : "○"} Product image</li>
            <li>{publication.hasActiveDefaultVariant ? "✓" : "○"} Active default variant</li>
            <li>{publication.hasCompleteListing ? "✓" : "○"} Listing with price, currency, and availability</li>
            <li>{publication.hasRequiredAttributes ? "✓" : "○"} Required category attributes</li>
          </ul> : <p>Checking publication requirements…</p>}
          {canPublish && product.productStatus === "draft" && <button
            type="button"
            disabled={publishing || !publication || !publication.hasCategory || !publication.hasActiveImage ||
              !publication.hasActiveDefaultVariant || !publication.hasCompleteListing || !publication.hasRequiredAttributes}
            onClick={publishProduct}
          >{publishing ? "Publishing…" : "Publish product"}</button>}
          {publicationError && <p className={styles.error} role="alert">{publicationError}</p>}
        </section>
        <h2>Listings</h2>
        {product.listings.length === 0 ? <p>No current listings for this product.</p> : <>
          <div className={styles.tableWrap}><table>
            <thead><tr><th>Variant</th><th>Listing</th><th>Status</th><th>Price</th><th>Availability</th><th>Available stock</th></tr></thead>
            <tbody>{product.listings.map((listing) => <tr key={listing.listingId}>
              <td>{[listing.color, listing.size, listing.variantCode].filter(Boolean).join(" · ") || "Variant"}</td>
              <td><code>{listing.listingId}</code></td>
              <td>{listing.listingStatus}</td>
              <td>{listing.price === null || listing.currency === null ? "Unknown" : `${listing.currency} ${listing.price.toLocaleString()}`}</td>
              <td>{listing.availability}</td>
              <td>{availableStock(listing)}</td>
            </tr>)}</tbody>
          </table></div>
          {product.hasMoreListings && <p>Showing the first 50 listings.</p>}
          {canEdit && <section className={styles.stockEditors} aria-label="Update listing stock">
            <h2>Update stock and availability</h2>
            {product.listings.map((listing) => <StockEditor key={listing.listingId}
              vendorId={vendorId} productId={productId} listing={listing} onSaved={refreshProduct} />)}
          </section>}
        </>}
        <p className={styles.note}>Stock marked unknown has not been reported; it is not zero.</p>
      </> : null}
    </section>
  </main>;
}
