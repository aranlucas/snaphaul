import {
  MARKETPLACE_CONFIG,
  MARKETPLACES,
  SellerDetailsSchema,
  type Marketplace,
  type SellerDetails,
} from "@/lib/marketplaces";

type SellerFieldsProps = {
  busy: boolean;
  marketplace: Marketplace;
  setMarketplace: (value: Marketplace) => void;
  details: Required<SellerDetails>;
  onDetailChange: (key: keyof SellerDetails, value: string) => void;
};

export function SellerFields({
  busy,
  marketplace,
  setMarketplace,
  details,
  onDetailChange,
}: SellerFieldsProps) {
  return (
    <>
      <fieldset className="marketplace-fieldset" disabled={busy}>
        <legend className="section-heading">Choose your marketplace</legend>
        <div className="marketplace-grid">
          {MARKETPLACES.map((mp) => (
            <label
              className={`marketplace-option ${marketplace === mp ? "is-selected" : ""}`}
              key={mp}
            >
              <input
                type="radio"
                name="marketplace"
                value={mp}
                checked={marketplace === mp}
                onChange={() => setMarketplace(mp)}
              />
              <span>{MARKETPLACE_CONFIG[mp].name}</span>
              <span className="radio-mark" aria-hidden="true" />
            </label>
          ))}
        </div>
        <p className="fine marketplace-guidance">
          {marketplace === "etsy"
            ? "Check Etsy eligibility: vintage, handmade or craft supplies."
            : `A title tailored to ${MARKETPLACE_CONFIG[marketplace].name}’s ${MARKETPLACE_CONFIG[marketplace].titleLimit}-character limit.`}
        </p>
      </fieldset>
      <details className="seller-details">
        <summary>
          <span>Fill in what photos can’t tell</span>
          <span className="fine">Optional</span>
        </summary>
        <p className="fine">Your details take priority over photo interpretation.</p>
        <fieldset disabled={busy} className="detail-grid">
          {(
            [
              ["brand", "Brand", "e.g. Levi’s"],
              ["condition", "Condition", "e.g. Gently used"],
              ["size", "Size / measurements", "e.g. M, 22 in pit to pit"],
              ["originalPrice", "Original price", "e.g. $90 USD"],
              ["flaws", "Flaws or wear", "Be specific about marks or damage"],
              ["notes", "Anything else", "Material, age, what’s included…"],
            ] as const
          ).map(([key, label, placeholder]) => (
            <label
              className={key === "flaws" || key === "notes" ? "field field-wide" : "field"}
              key={key}
            >
              <span>{label}</span>
              <input
                placeholder={placeholder}
                maxLength={SellerDetailsSchema.shape[key].unwrap().maxLength ?? undefined}
                value={details[key]}
                onChange={(e) => onDetailChange(key, e.target.value)}
              />
            </label>
          ))}
        </fieldset>
      </details>
    </>
  );
}
