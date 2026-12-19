import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { readMp4DurationSeconds } from "../_shared/mp4Duration.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PRODUCTION_DOMAINS = new Set(["lazoraai.com", "www.lazoraai.com", "dogmilkai.com", "www.dogmilkai.com"]);

type ProductConfig = {
  kind: "subscription" | "credit_pack" | "welcome_gift" | "template_single_generation";
  liveId: string;
  testId?: string;
};

const PRODUCTS: Record<string, ProductConfig> = {
  "pdt_0NcgjVAuBCls2boj8YVVr": {
    kind: "subscription", liveId: "pdt_0NcgjVAuBCls2boj8YVVr", testId: "pdt_0NcggxPQDj4ubWiMm4v1R",
  },
  "pdt_0NctYcepOLToIEIh1qBxi": {
    kind: "subscription", liveId: "pdt_0NctYcepOLToIEIh1qBxi", testId: "pdt_0Ndog1iWEKzhVYPKqZmkk",
  },
  "pdt_0NcgjXHAv4YGQGRus5jTK": {
    kind: "credit_pack", liveId: "pdt_0NcgjXHAv4YGQGRus5jTK", testId: "pdt_0NcghkLi3zBTrLsbGGn19",
  },
  "pdt_0NcgjZRQg8BmUo91hSPAw": {
    kind: "credit_pack", liveId: "pdt_0NcgjZRQg8BmUo91hSPAw", testId: "pdt_0NcgiNG0uIQjRipAMZ15E",
  },
  "pdt_0Ncgjbbx6J3ziExgmpLvs": {
    kind: "credit_pack", liveId: "pdt_0Ncgjbbx6J3ziExgmpLvs", testId: "pdt_0NcgiRadG6WEpRdvKgWqc",
  },
  "pdt_0Nj2BOIxjWXYK7KJFznSj": {
    kind: "welcome_gift", liveId: "pdt_0Nj2BOIxjWXYK7KJFznSj",
  },
  "pdt_0Nj2BYdzYVo0gpmFzdwyl": {
    kind: "welcome_gift", liveId: "pdt_0Nj2BYdzYVo0gpmFzdwyl",
  },
  "pdt_0Nj2BkTObSUe7155RRQsG": {
    kind: "welcome_gift", liveId: "pdt_0Nj2BkTObSUe7155RRQsG",
  },
  "pdt_0Nmwq5LW1mFDcLmfPtUta": {
    kind: "template_single_generation", liveId: "pdt_0Nmwq5LW1mFDcLmfPtUta",
    testId: Deno.env.get("DODO_TEST_QUICK_USE_PRODUCT_ID") || undefined,
  },
};

type TemplateCashQuote = { credits: number; priceCents: number; templateId: string; versionId: string; templateName: string };

function serviceDb() {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) throw new Error("Template payment verification is not configured");
  return createClient(SUPABASE_URL, serviceKey, { auth: { persistSession: false } });
}

async function getOrCreateTemplateProduct(
  quote: TemplateCashQuote, mode: "live" | "test", apiUrl: string, apiKey: string,
): Promise<string> {
  const db = serviceDb();
  const match = { version_id: quote.versionId, price_cents: quote.priceCents, mode };
  const { data: existing, error: lookupError } = await db.from("template_cash_products")
    .select("dodo_product_id").match(match).maybeSingle();
  if (lookupError) throw new Error("Template product registry is unavailable");
  if (existing?.dodo_product_id) return existing.dodo_product_id;

  // Dodo retries a concurrent or interrupted create with the same response.
  // The database key keeps the chosen product stable for future checkouts.
  const response = await fetch(`${apiUrl}/products`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `template-${mode}-${quote.versionId}-${quote.priceCents}`,
    },
    body: JSON.stringify({
      name: quote.templateName,
      description: "Credits for one generation of the selected Dogmilk AI template.",
      tax_category: "saas",
      price: {
        type: "one_time_price", currency: "USD", price: quote.priceCents,
        tax_inclusive: false, pay_what_you_want: false,
        discount_bps: 0, purchasing_power_parity: false,
      },
      metadata: {
        lazora_template_id: quote.templateId,
        lazora_version_id: quote.versionId,
        lazora_price_cents: String(quote.priceCents),
      },
    }),
  });
  if (!response.ok) {
    console.error("Dodo template product creation failed", response.status, await response.text());
    throw new Error("Could not create the fixed-price Dodo product");
  }
  const created = await response.json() as { product_id?: string };
  if (!created.product_id) throw new Error("Dodo did not return a product ID");
  const { error: saveError } = await db.from("template_cash_products").insert({
    ...match, template_id: quote.templateId, dodo_product_id: created.product_id,
  });
  if (saveError) {
    // Another checkout may have won the race; never use an unregistered product.
    const { data: winner } = await db.from("template_cash_products")
      .select("dodo_product_id").match(match).maybeSingle();
    if (!winner?.dodo_product_id) throw new Error("Could not register the fixed-price product");
    return winner.dodo_product_id;
  }
  return created.product_id;
}

async function quoteTemplateCashPurchase(
  metadata: Record<string, unknown>,
  userId: string,
): Promise<TemplateCashQuote> {
  const templateId = String(metadata.templateId || "");
  const versionId = String(metadata.templateVersionId || "");
  if (!UUID_PATTERN.test(templateId) || !UUID_PATTERN.test(versionId)) throw new Error("Invalid template selection");
  const db = serviceDb();
  const { data: template, error: templateError } = await db.from("templates")
    .select("id,status,current_version_id").eq("id", templateId).maybeSingle();
  if (templateError || template?.status !== "published" || template.current_version_id !== versionId) {
    throw new Error("This template version is no longer available");
  }
  const [{ data: version, error: versionError }, { data: assets, error: assetsError }] = await Promise.all([
    db.from("template_versions").select("name,display_name,workflow,quick_use_definition")
      .eq("id", versionId).eq("template_id", templateId).maybeSingle(),
    db.from("template_assets").select("id,duration_seconds")
      .eq("version_id", versionId).eq("template_id", templateId),
  ]);
  if (versionError || assetsError || !version) throw new Error("Could not verify template price");
  const workflow = version.workflow as { steps?: Array<Record<string, unknown>> } | null;
  const steps = workflow?.steps;
  if (!Array.isArray(steps) || steps.length === 0) throw new Error("This template has no published workflow");
  const requestedCredits = Number(metadata.estimatedCredits);
  if (!Number.isSafeInteger(requestedCredits) || requestedCredits < 1 || requestedCredits > 20000) {
    throw new Error("Invalid template credit quote");
  }
  const templateName = String(version.display_name || version.name || "Dogmilk AI template generation").trim().slice(0, 100);
  if (templateId === "3af71db4-5e28-4ec3-91bc-8e6072cf7654") {
    const path = String(metadata.sourceVideoPath || "");
    if (!new RegExp(`^${userId}/quick-use-inputs/cash-quote/[0-9a-f-]+\\.(mp4|mov)$`, "i").test(path)) {
      throw new Error("Upload your original video before checkout");
    }
    const { data: video, error: downloadError } = await db.storage.from("user-uploads").download(path);
    if (downloadError || !video || video.size === 0 || video.size > 25 * 1024 * 1024) throw new Error("Original video must be at most 25 MB");
    const seconds = readMp4DurationSeconds(new Uint8Array(await video.arrayBuffer()));
    if (seconds < 4 || seconds > 15) throw new Error("Original video must be 4–15 seconds");
    const outputSeconds = Math.ceil(seconds);
    const credits = Math.ceil((Math.max(seconds, outputSeconds) + outputSeconds) * 0.057 * 195 - 1e-9);
    if (credits !== requestedCredits) throw new Error("The video price changed. Refresh and try again.");
    return { credits, priceCents: 199 + Math.max(0, outputSeconds - 5) * 20, templateId, versionId, templateName };
  }
  const publishedBlocks = (version.quick_use_definition as { blocks?: Array<{ candidateId?: string }> } | null)?.blocks;
  const firstInputs = steps[0]?.inputs as Array<Record<string, unknown>> | undefined;
  const isLegacyDancingCats = templateId === "5a24ca4b-9159-4eb1-b9f4-7c1a397c2600"
    && Number((steps[0]?.parameters as Record<string, unknown> | undefined)?.duration ?? 5) === 5
    && ((steps[0]?.parameters as Record<string, unknown> | undefined)?.quality ?? "480p") === "480p";
  const isFixedSeedance = steps.length === 1 && steps[0]?.capability === "video.seedance_reference"
    && (isLegacyDancingCats || Number.isSafeInteger(Number((steps[0].parameters as Record<string, unknown> | undefined)?.cashPriceCents)))
    && Array.isArray(publishedBlocks) && Array.isArray(firstInputs)
    && !publishedBlocks.some((block) => block.candidateId?.startsWith("quick-use:setting:"))
    && !firstInputs.filter((input) => input.assetType === "video").some((input) =>
      publishedBlocks.some((block) => block.candidateId === `quick-use:input:${encodeURIComponent(String(steps[0].id))}:${encodeURIComponent(String(input.slot))}`));
  if (!isFixedSeedance) {
    if (!Array.isArray(publishedBlocks) || publishedBlocks.length === 0) throw new Error("This template has no published Quick Use form");
    // The payment grants exactly the quoted credits. Generation still uses the
    // normal credit deduction, so a manipulated quote cannot generate for less.
    const priceCents = Math.max(199, Math.ceil(requestedCredits * 1.1 / 100) * 100 - 1);
    return { credits: requestedCredits, priceCents, templateId, versionId, templateName };
  }
  const step = steps[0];
  const parameters = step.parameters as Record<string, unknown> | undefined;
  const inputs = step.inputs as Array<Record<string, unknown>> | undefined;
  const blocks = (version.quick_use_definition as { blocks?: Array<{ candidateId?: string }> } | null)?.blocks;
  if (!Array.isArray(blocks) || blocks.length === 0 || !Array.isArray(inputs)) {
    throw new Error("This template has no published Quick Use price");
  }
  if (blocks.some((block) => block.candidateId?.startsWith("quick-use:setting:"))) {
    throw new Error("Cash checkout for user-editable generation settings is not yet supported");
  }
  const videoInputs = inputs.filter((input) => input.assetType === "video");
  if (videoInputs.length === 0 || videoInputs.some((input) =>
    blocks.some((block) => block.candidateId === `quick-use:input:${encodeURIComponent(String(step.id))}:${encodeURIComponent(String(input.slot))}`))) {
    throw new Error("Cash checkout for replaceable video references is not yet supported");
  }
  const assetDurations = new Map((assets || []).map((asset) => [asset.id, Number(asset.duration_seconds || 0)]));
  const referenceSeconds = videoInputs.reduce((sum, input) => sum + assetDurations.get(String(input.templateAssetId || ""))!, 0);
  const duration = Number(parameters?.duration);
  const quality = String(parameters?.quality || "480p");
  const priceCents = isLegacyDancingCats ? 199 : Number(parameters?.cashPriceCents);
  const adjustment = Number(parameters?.priceAdjustmentCredits || 0);
  if (!Number.isFinite(referenceSeconds) || referenceSeconds < 2 || referenceSeconds > 15
    || !Number.isSafeInteger(duration) || duration < 4 || duration > 15
    || !["480p", "720p", "1080p"].includes(quality)
    || !Number.isSafeInteger(priceCents) || priceCents < 199 || priceCents > 100000
    || !Number.isSafeInteger(adjustment) || adjustment < -1000 || adjustment > 10000) {
    throw new Error("Invalid published template price");
  }
  const rate = { "480p": 0.057, "720p": 0.121, "1080p": 0.302 }[quality as "480p" | "720p" | "1080p"];
  const legacy = templateId === "5a24ca4b-9159-4eb1-b9f4-7c1a397c2600"
    && duration === 5 && quality === "480p" && referenceSeconds <= 7;
  const base = legacy ? 123 : Math.ceil((Math.max(referenceSeconds, duration) + duration) * rate * 195 - 1e-9);
  const credits = Math.max(1, base + adjustment);
  if (credits !== Number(metadata.estimatedCredits)) throw new Error("The template price changed. Refresh and try again.");
  return { credits, priceCents, templateId, versionId, templateName };
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-client-info, apikey",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isProduction(origin: string | null): boolean {
  if (!origin) return true;
  try {
    return PRODUCTION_DOMAINS.has(new URL(origin).hostname);
  } catch {
    return true;
  }
}

function safeReturnUrl(candidate: unknown, origin: string | null): string {
  const fallback = "https://dogmilkai.com/#/pricing";
  if (typeof candidate !== "string") return fallback;
  try {
    const url = new URL(candidate);
    const allowed = PRODUCTION_DOMAINS;
    if (origin) {
      try { allowed.add(new URL(origin).hostname); } catch { /* ignore */ }
    }
    return url.protocol === "https:" && allowed.has(url.hostname) ? url.toString() : fallback;
  } catch {
    return fallback;
  }
}

function getBilling(countryCode: string) {
  const billingMap: Record<string, { city: string; country: string; state: string; street: string; zipcode: string }> = {
    US: { city: "New York", country: "US", state: "NY", street: "NA", zipcode: "10001" },
    SG: { city: "Singapore", country: "SG", state: "Singapore", street: "NA", zipcode: "000000" },
    CN: { city: "Shanghai", country: "CN", state: "Shanghai", street: "NA", zipcode: "200000" },
    GB: { city: "London", country: "GB", state: "England", street: "NA", zipcode: "SW1A1AA" },
  };
  return billingMap[countryCode] || billingMap.US;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  // Legacy Dodo endpoint is deliberately closed to new purchases. Keep the
  // historical webhook separately for existing refunds and subscriptions.
  return json(503, { error: "New purchases are unavailable during payment migration" });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json(401, { error: "Unauthorized" });

    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: { user }, error: authError } = await supabase.auth.getUser(
      authHeader.slice("Bearer ".length),
    );
    if (authError || !user?.id || !user.email) return json(401, { error: "Unauthorized" });

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const requestedProductId = typeof body?.productId === "string" ? body.productId : "";
    const product = PRODUCTS[requestedProductId];
    if (!product) return json(400, { error: "Unknown product" });

    const origin = req.headers.get("origin") || req.headers.get("referer");
    const production = isProduction(origin);
    if (!production && !product.testId && product.kind !== "template_single_generation") {
      return json(503, { error: "This product is not configured in test mode" });
    }

    if (product.kind === "welcome_gift") {
      const { data: eligibility, error: eligibilityError } = await supabase.rpc(
        "get_my_welcome_gift_eligibility",
      );
      if (eligibilityError) {
        console.error("Welcome gift eligibility check failed", eligibilityError.message);
        return json(500, { error: "Unable to verify offer eligibility" });
      }
      if (!eligibility?.eligible) {
        return json(403, {
          error: "Welcome gift is not available",
          reason: eligibility?.reason || "not_eligible",
        });
      }
    }

    const apiUrl = production
      ? "https://live.dodopayments.com"
      : "https://test.dodopayments.com";
    const apiKey = production
      ? Deno.env.get("DODO_API_KEY")
      : Deno.env.get("DODO_TEST_API_KEY");
    if (!apiKey) return json(500, { error: "Payment service is not configured" });

    let actualProductId = production ? product.liveId : product.testId!;
    const successUrl = safeReturnUrl(body?.successUrl, origin);
    const country = typeof body?.country === "string" ? body.country.toUpperCase() : "US";
    const clientMetadata = body?.metadata && typeof body.metadata === "object"
      ? body.metadata as Record<string, unknown>
      : {};
    const metadata: Record<string, string> = {
      ...Object.fromEntries(
        Object.entries(clientMetadata)
          .filter(([key, value]) => /^[a-zA-Z0-9_]{1,40}$/.test(key) && typeof value === "string")
          .map(([key, value]) => [key, String(value).slice(0, 200)]),
      ),
      user_id: user.id,
      user_email: user.email,
      purchase_type: product.kind,
      live_product_id: product.liveId,
    };

    let templateQuote: TemplateCashQuote | null = null;
    if (product.kind === "template_single_generation") {
      try {
        templateQuote = await quoteTemplateCashPurchase(clientMetadata, user.id);
      } catch (error) {
        return json(409, { error: error instanceof Error ? error.message : "Could not verify template price" });
      }
      metadata.templateId = templateQuote.templateId;
      metadata.templateVersionId = templateQuote.versionId;
      metadata.estimatedCredits = String(templateQuote.credits);
      metadata.quotedCashPriceCents = String(templateQuote.priceCents);
      try {
        actualProductId = await getOrCreateTemplateProduct(
          templateQuote, production ? "live" : "test", apiUrl, apiKey,
        );
      } catch (error) {
        console.error("Template product setup failed", error);
        return json(503, { error: "Template cash checkout is not ready" });
      }
      metadata.fixed_template_product_id = actualProductId;
    }

    const common = {
      billing: getBilling(country),
      customer: {
        email: user.email,
        name: user.user_metadata?.name || user.email.split("@")[0],
      },
      payment_link: true,
      return_url: successUrl,
      metadata,
    };

    const isSubscription = product.kind === "subscription";
    const endpoint = isSubscription ? "/subscriptions" : "/payments";
    let requestBody: Record<string, unknown> = isSubscription
      ? { ...common, product_id: actualProductId, quantity: 1 }
      : { ...common, product_cart: [{ product_id: actualProductId, quantity: 1 }] };

    if (templateQuote) {
      const productResponse = await fetch(`${apiUrl}/products/${actualProductId}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!productResponse.ok) return json(502, { error: "Could not verify the Dodo product price" });
      const dodoProduct = await productResponse.json() as { price?: Record<string, unknown> };
      const dodoPrice = dodoProduct.price;
      if (dodoPrice?.type !== "one_time_price" || dodoPrice?.pay_what_you_want === true
        || dodoPrice?.currency !== "USD" || Number(dodoPrice?.price) !== templateQuote.priceCents
        || dodoPrice?.tax_inclusive !== false || Number(dodoPrice?.discount_bps || dodoPrice?.discount || 0) !== 0
        || dodoPrice?.purchasing_power_parity === true) {
        return json(503, { error: "The fixed-price Dodo product configuration changed. Contact support." });
      }
      requestBody = {
        product_cart: [{ product_id: actualProductId, quantity: 1 }],
        customer: common.customer,
        return_url: successUrl,
        metadata,
        customization: { show_inline_discount_input: false },
        feature_flags: { allow_discount_code: false },
      };
    }

    const response = await fetch(`${apiUrl}${templateQuote ? "/checkouts" : endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const details = await response.text();
      console.error("Dodo checkout creation failed", response.status, details);
      return json(502, { error: "Failed to create checkout" });
    }

    const data = await response.json();
    const checkoutUrl = data.payment_link || data.checkout_url || data.url;
    const paymentId = data.payment_id || data.subscription_id || data.session_id || data.id;
    if (!checkoutUrl || !paymentId) {
      console.error("Dodo response did not contain checkout identifiers", data);
      return json(502, { error: "Invalid checkout response" });
    }

    return json(200, {
      checkout_url: checkoutUrl,
      payment_id: paymentId,
      mode: production ? "live" : "test",
    });
  } catch (error) {
    console.error("create-checkout error", error);
    return json(500, { error: "Internal error" });
  }
});
