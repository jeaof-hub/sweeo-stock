/* Product photos cut from the SWEEO spec sheets. One photo serves every colour temperature of the same housing.
 * A model without a rule here has no photo: never guess from a similar name, a wrong photo is worse than none. */
(function (root) {
  "use strict";
  const DIR = "./assets/products/";
  // [model pattern, photo]. Models are compared in upper case; C / N / W = 6500K / 4000K / 3000K.
  const RULES = [
    [/^LFM-A19[CNW]5F8$/, "bulb-lfm-5w"], [/^LFM-A19[CNW]12F8$/, "bulb-lfm-12w"],
    [/^LKM-A19[CNW]0528$/, "bulb-lkm-5w"], [/^LKM-A19[CNW]0728$/, "bulb-lkm-7w"], [/^LKM-A19[CNW]0928$/, "bulb-lkm-9w"],
    [/^LKM-A19[CNW]1228-L$/, "bulb-lkm-12w"], [/^LKM-A19[CNW]1328$/, "bulb-lkm-13w"], [/^LKM-A19[CNW]1528-L$/, "bulb-lkm-15w-l"], [/^LKM-A19[CNW]1528$/, "bulb-lkm-15w"],
    [/^LKM-T140[CW]F8-50W-L$/, "bulb-t140-50w"], [/^LOM-A19[CNW]528-G$/, "bulb-glass-5w"], [/^LOM-A19[CNW]728-G$/, "bulb-glass-7w"], [/^LUM-A19CNW122[78]$/, "bulb-3color-12w"],
    [/^LFM-KIT[CNW]152[89]$/, "circular-15w"], [/^(LFM-KIT[CNW]222[78]|LRM-KIT[CNW]222[89]|LSA-KIT[CNW]2428)$/, "circular-22w"], [/^LFM-KIT[CNW]352[78](-L)?$/, "circular-35w"], [/^LFM-KITCNW3528$/, "circular-35w-3color"],
    [/^LKM-DL[CNW]S27R0928-4$/, "downlight-round-9w"], [/^LKM-DL[CNW]S27R1728-6$/, "downlight-round-17w"], [/^LKM-DL[CNW]S27R2428-8$/, "downlight-round-24w"],
    [/^LKM-DL[CNW]S27S0928$/, "downlight-square-9w"], [/^LKM-DL[CNW]S27S1728$/, "downlight-square-17w"], [/^LKM-DL[CNW]S27S2428$/, "downlight-square-24w"],
    [/^LKM-DLCNW27R1728$/, "downlight-3color-17w"], [/^LZM-DL[CNW]R12F8$/, "downlight-slim-12w"], [/^LZM-DL[CNW]R12F8-SM$/, "downlight-surface-12w"],
    [/^LHC-YE02TG[CNW]-50W$/, "flood-ye02-50w"], [/^LHC-YE02TG[CNW]-100W$/, "flood-ye02-100w"],
    [/^LKM-FL3022[CNW]-50W$/, "flood-fl3022-50w"], [/^LKM-FL3022[CNW]-150W$/, "flood-fl3022-150w"], [/^LKM-FL3022[CNW]-200W$/, "flood-fl3022-200w"], [/^LKM-FL3022[CNW]-300W$/, "flood-fl3022-300w"], [/^LKM-FL3022[CNW]-400W$/, "flood-fl3022-400w"],
    [/^LNM-F218-050-/, "flood-f218-50w"], [/^LNM-F218-100-/, "flood-f218-100w"], [/^LNM-F218-200-/, "flood-f218-200w"], [/^LOC-FL08-060-/, "flood-fl08"],
    [/^LGH-TFD-240-/, "flood-tfd-240w"], [/^LGH-TFD-300-/, "flood-tfd-300w"], [/^LGH-TFD-600-/, "flood-tfd-600w"], [/^LGH-TFD-1500-/, "flood-tfd-1500w"],
    [/^LHC-UFO100B-(3090|6590)(-Z0)?$/, "highbay-ufo-100w"], [/^LHC-UFO150B-(3090|6590)$/, "highbay-ufo-150w"], [/^LHC-UFO200B-(3090|6590)$/, "highbay-ufo-200w"],
    [/^LOC-HB25-(100|120|150|200)H-/, "highbay-hb25"], [/^LOC-HB44-(80|100|120|150|200)H-/, "highbay-hb44"], [/^LOC-HB61-/, "highbay-hb61"], [/^LOC-HB68-(100|150|200)H?-/, "highbay-hb68"],
    [/^LOB-HL100W$/, "highbay-hl100w"], [/^LOZ-GCD(120|150|200)H/, "highbay-gcd"],
    [/^LEM-MR16[CNW]5F8$/, "mr16-lem"], [/^LEM-CL16[CNW]5F8$/, "mr16-downlight"], [/^LOB-MR16[CNW]6F8-40-DM$/, "mr16-lob-6w"],
    [/^LFM-PL40[CNW]28$/, "panel-600x600"], [/^LFM-PL40[CNW]28-S$/, "panel-300x1200"], [/^LFM-PL80[CNW]28$/, "panel-600x1200"],
    [/^LHC-TTG01-60-/, "solar-flood-60w"], [/^LHC-TTG01-100-/, "solar-flood-100w"], [/^LHC-TTG01-200-/, "solar-flood-200w"],
    [/^LHC-TLD05-60-/, "solar-street-60w"], [/^LHC-TLD05-100-/, "solar-street-100w"], [/^LHC-TLD05-150-/, "solar-street-150w"],
    [/^LHC-BL06LD100-/, "street-bl06-100w"], [/^LHC-LD(30|50|100|150)-/, "street-ld"], [/^LOC-ST19-50-/, "street-st19-50w"], [/^LOZ-LD(25|55)KS-/, "street-ldks"],
    [/^LAM-T6CS1812F8-AP$/, "t6-18w-ap"], [/^LAM-T6[CNW]S1812F8$/, "t6-18w"], [/^LAM-T6CS2412F8$/, "t6-24w"],
    [/^LFM-T8[CNW](0906|1812)2[78]-GFM?$/, "t8-fitting"], [/^T8 FITTING BOX$|^LED T8 18W 6500K GLASS FITTING, SINGLE END$/, "t8-fitting"], [/^LFM-T8[CNW]090627-G$/, "t8-lfm-9w"], [/^LKM-T8[CNW]090628-G$/, "t8-lkm-9w"], [/^LOP-T8CS0906F8-L$/, "t8-lop-9w"],
    [/^LFM-T8[CNW]181228-G-S$/, "t8-single-end-18w"], [/^LFM-T8[CNW]181227-G$/, "t8-lfm-18w"],
    [/^LOI-T8CS1812F8-L$/, "t8-loi-18w"], [/^LOI-T8W1212F8$/, "t8-loi-12w"], [/^LOM-T8CS1812F8$/, "t8-lom-18w"], [/^LUM-T8[CNW]181228-RG$/, "t8-insert-18w"], [/^LUM-T8[CNW]181228-RGS$/, "t8-switch-18w"]
  ];
  const cache = new Map();
  // Item → address of its photo, or "". An item without a model name is matched on its description.
  function url(item) {
    const model = String(item?.model || item?.spec || "").trim().toUpperCase(); if (!model) return "";
    if (!cache.has(model)) { const hit = RULES.find(([pattern]) => pattern.test(model)); cache.set(model, hit ? `${DIR}${hit[1]}.webp` : ""); }
    return cache.get(model);
  }
  root.SWEEO_PRODUCT_IMAGES = { RULES, url };
})(typeof window === "undefined" ? globalThis : window);
