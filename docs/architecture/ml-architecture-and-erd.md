# Sahulat ML architecture and catalog ERD

Source review: 2026-11-15. This describes repository code and migrations, not a new
live-inference or accuracy benchmark. Feature availability depends on deployment
flags and provisioned model assets. The ERD covers the ML/catalog subset.

## Components and responsibilities

| Component | Implementation | Responsibility |
| --- | --- | --- |
| Browser | Next.js/React | Inputs, recording/upload, transcript review, results |
| Backend | ASP.NET Core | Validation, authorization, orchestration, eligibility, database reads/writes |
| Embeddings | Python/FastAPI, FashionCLIP ViT-B/32 | Text/image vectors in a shared 512-dimensional space; experimental catalog path |
| English ASR | Python, Whisper large-v3 | Speech to text using pinned local weights |
| Urdu/Sindhi ASR | Python, Canopy-M | Speech to text, declared language, greedy CTC decoding |
| Data/index | PostgreSQL/pgvector | Catalog truth and versioned image embeddings |
| Vendor Business Assistant | .NET rules and scoped SQL | Intent classification and factual catalog/stock answers |

The current Vendor Business Assistant is deterministic. Its implementation does
not invoke an LLM. Models do not determine authoritative stock, prices, ownership,
offer acceptance or payment totals. Those remain backend/database decisions.

```mermaid
flowchart LR
    UI["Next.js: text / image / voice"] --> API[".NET API: validate and authorize"]
    API --> VOICE["Python ASR: Whisper / Canopy-M"]
    VOICE --> REVIEW["Transcript review in UI"]
    REVIEW --> API
    API -->|experimental catalog path| FC["Python FashionCLIP"]
    FC --> VECTOR["512-D query embedding"]
    VECTOR --> RANK[".NET: eligible-catalog ranking"]
    RANK --> DB[("PostgreSQL + pgvector")]
    API -->|keyword / catalog queries| DB
    DB --> RESULTS["Actual product results"]
```

The Python embedding endpoint returns embeddings. The .NET catalog indexer owns
database updates; Python does not write commerce data.

## Model mechanics

FashionCLIP loads a pinned CLIP checkpoint with two towers: an image encoder based
on ViT-B/32 and a text encoder. The text tokenizer uses context length 77. Both
towers project into the same 512-D space and L2-normalize their outputs.

```mermaid
flowchart LR
    IMAGE["Image"] --> PRE["Image preprocessing"] --> IE["ViT-B/32 image encoder"]
    TEXT["Reviewed text"] --> TOK["Tokenizer"] --> TE["CLIP text encoder"]
    IE --> IV["Normalized 512-D image vector"]
    TE --> TV["Normalized 512-D text vector"]
    IV --> F["Optional normalized-sum fusion"]
    TV --> F
    F --> COS["Cosine comparison with indexed catalog images"]
```

When both vectors exist, `q = normalize(text_vector + image_vector)`. With one input,
its vector is used directly. This is equal-weight vector fusion, not a trained
fusion network. A zero-direction sum is rejected. The SQL ranking aggregates a
product's best matching eligible image: `similarity = 1 - min(cosine_distance)`.
Similarity is a ranking score, not calibrated probability or classification accuracy.

The voice router uses caller-selected language: `en -> Whisper large-v3`,
`ur/sd -> Canopy-M`. Pashto is a separately gated experimental Whisper-medium path.
The current catalog multimodal service requires reviewed query text for voice:
audio records provenance there; transcription happens in the prior review step.
The browser sends the complete recording after it stops; transcription is not
streamed. The legacy direct audio-to-search route returns 410 because it bypassed
transcript review.

Product image indexing is inference: upload/update queues an image, the .NET
indexer claims work, Python produces its embedding, and .NET stores it with version,
image hash and status. Updating the image invalidates/requeues its index entry.
This does not retrain model weights on each upload.

## ML/catalog ERD

Names below correspond to existing tables in `catalog`, `inventory` and `search`.
`FASHIONCLIP_IMAGE_INDEX` is the shorter diagram label for
`search.experimental_fashionclip_image_index_v1`.

```mermaid
erDiagram
    VENDORS ||--o{ PRODUCTS : owns
    CATEGORIES o|--o{ PRODUCTS : classifies
    PRODUCTS ||--o{ PRODUCT_VARIANTS : defines
    PRODUCT_VARIANTS ||--o{ LISTINGS : offers
    LISTINGS ||--o| INVENTORY_BALANCES : stock
    PRODUCTS ||--o{ PRODUCT_IMAGES : has
    PRODUCT_VARIANTS o|--o{ PRODUCT_IMAGES : optionally_scopes
    PRODUCT_IMAGES ||--o| FASHIONCLIP_IMAGE_INDEX : indexed_as

    VENDORS {
        uuid id PK
        text display_name
        text status
    }
    CATEGORIES {
        uuid id PK
        uuid parent_id FK
        text name
    }
    PRODUCTS {
        uuid id PK
        uuid vendor_id FK
        uuid category_id FK
        text name
        text description
        text status
    }
    PRODUCT_VARIANTS {
        uuid id PK
        uuid product_id FK
        text variant_code
        text color
        text size
    }
    LISTINGS {
        uuid id PK
        uuid variant_id FK
        numeric price
        text currency
        text availability
        text status
    }
    INVENTORY_BALANCES {
        uuid listing_id PK,FK
        int on_hand_quantity
        int reserved_quantity
    }
    PRODUCT_IMAGES {
        uuid id PK
        uuid product_id FK
        uuid variant_id FK
        text storage_key UK
        text sha256
        text status
    }
    FASHIONCLIP_IMAGE_INDEX {
        uuid image_id PK,FK
        vector embedding "512 dimensions"
        text embedding_version
        text image_sha256
        text status
        int attempt_count
    }
```

- A product has variants; a variant has listings carrying commercial price/state.
- An image belongs to a product and may additionally target one of that product's
  variants, enforced through its composite foreign key.
- Inventory has at most one balance per listing. Known available quantity is
  `on_hand_quantity - reserved_quantity`; null stock is unknown, not zero.
- Each image has at most one index row in this versioned index table. A pending
  row may lack its embedding; a ready row must have vector and version.
- Search eligibility requires the appropriate active/published catalog state,
  current ready image embeddings and confirmed positive stock. The FashionCLIP
  query applies category/vendor/price/attribute restrictions as well.

## Prototype and historical boundaries

- The older visual adapter supports OpenCLIP and FashionCLIP with a separate
  fixture/external-ID bridge. It should not be conflated with the live-catalog
  image index above.
- `search.product_text_lexical_v1` stores text plus PostgreSQL FTS `tsvector` and a
  corpus checksum. The legacy catalog service's semantic/hybrid branch queries
  this FTS index; the route label alone does not establish a neural dense model.
- `search.product_text_dense_v1` is a prototype using `vector(3)` and a toy encoder,
  not an implemented large multilingual text model. These two prototype tables
  contain product UUIDs but their migrations declare no product foreign keys;
  no enforced relationship is invented for them in this ERD.
- MMS and alternate ASR comparisons are evaluation work. Training gates remain
  separate from serving; this architecture does not claim a completed fine-tune
  or independently validated shopping-audio accuracy.
- Model checkpoints/configuration live in files/cache. No fictitious Models,
  TrainingRuns, AudioQueries or automatic per-query persistence tables are added
  to represent them.

## Source pointers

- `ml-pipeline/src/sahulat_visual/encoders/factory.py`
- `ml-pipeline/src/sahulat_visual/urdu_retrieval_pilot_v1.py`
- `ml-pipeline/src/sahulat_api/voice.py`
- `ml-pipeline/src/sahulat_voice/canopy.py`
- `backend/src/SahulatAI.Infrastructure/ML/FashionClipFusion.cs`
- `backend/src/SahulatAI.Infrastructure/Persistence/PostgresFashionClipCatalogSearchService.cs`
- `backend/src/SahulatAI.Infrastructure/Persistence/FashionClipCatalogIndexer.cs`
- `backend/src/SahulatAI.Application/Features/Assistant/VendorAssistantService.cs`
- `ml-pipeline/database/migrations/20260910_001_catalog_core_v1.sql`
- `ml-pipeline/database/migrations/20260926_002_search_lexical_v1.sql`
- `ml-pipeline/database/migrations/20260926_003_text_dense_prototype_v1.sql`
- `backend/database/migrations/20261017_007_fashionclip_live_catalog_v1.sql`
