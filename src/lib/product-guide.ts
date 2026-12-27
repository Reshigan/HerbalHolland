// The cannabinoid product guide: what's in each balm, cream and oil, what it's used for and how to use it safely.
// One copy for the shop (/guide, where the printed QR codes point) and herbalholland.com (/guide). The wording is the
// owner's (reviewed 27 December 2026): it says what is being studied and what is not established, and never that a
// product treats anything. `thc` marks a product with THC: the shop shows it, herbalholland.com and the Google Play
// app leave it out.
export type GuideProduct = { slug: string; name: string; kind: string; fact: string; factNote: string; route: string; thc: boolean; uses: { title: string; body: string }[]; context: string; safety: string[]; sources: { href: string; label: string }[] };

export const GUIDE_PATH = "/guide";
export const GUIDE = {
  title: "Understand your cannabinoid products",
  intro: "Explore each product: its formulation information, potential applications, safety and relevant research.",
  usesTitle: "Potential benefits and applications",
  safetyTitle: "Important safety information",
  sourcesTitle: "Further reading",
  moreTitle: "The other products",
  read: "Read product information",
  pictureNote: "Product packaging supplied for identification",
  noteTitle: "Educational information only",
  note: "Not medical advice, a prescription, an endorsement or a claim of registration. This guide does not replace medical assessment. Confirm the full label, certificate of analysis, contraindications and South African regulatory status before use. Product information based on supplied packaging; reviewed 27 December 2026.",
} as const;

export const GUIDE_PRODUCTS: GuideProduct[] = [
  {
    "slug": "balm-1-1",
    "name": "1:1 THC + CBD Balm",
    "kind": "THC + CBD topical",
    "fact": "75 mg THC + 75 mg CBD per 50 g",
    "factNote": "1.5 mg THC + 1.5 mg CBD per gram",
    "route": "External use only · Adults 18+ · Contains THC",
    "thc": true,
    "uses": [
      {
        "title": "Localised comfort",
        "body": "A topical balm used during massage may provide temporary comfort where muscles or joints feel sore."
      },
      {
        "title": "Muscle and joint tension",
        "body": "Massage can support relaxation and may ease perceived stiffness or tension."
      },
      {
        "title": "Neuropathic discomfort",
        "body": "Cannabinoids have been studied for pain associated with altered nerve function; topical combination products need further study."
      }
    ],
    "context": "This particular balm has not been clinically tested in the information supplied. Studies of oral THC/CBD products cannot establish the effect of this topical formulation. Absorption varies by formulation and skin condition.",
    "safety": [
      "Use only externally, on intact skin. Follow the label, patch-test first, and wash hands after use.",
      "Avoid eyes, mucous membranes, broken or inflamed skin, heat or occlusive dressings. Keep away from children and pets.",
      "Contains THC. Avoid during pregnancy and breastfeeding unless specifically advised by a clinician; do not assume absence of impairment or systemic absorption. Athletes should not consider it anti-doping safe.",
      "The label implies 0.15% THC by weight. SAHPRA's THC scheduling and exceptions must be assessed before any supply or advertising; this guide does not establish legal market authorisation."
    ],
    "sources": [
      {
        "href": "https://effectivehealthcare.ahrq.gov/sites/default/files/related_files/cer-250-cannabis-2025-surv-rep-update.pdf",
        "label": "AHRQ: Living systematic review of cannabis and other plant-based treatments for chronic pain (2025 update)"
      },
      {
        "href": "https://pubmed.ncbi.nlm.nih.gov/31793418/",
        "label": "Xu et al.: Topical cannabidiol oil and peripheral neuropathy; small randomised study"
      },
      {
        "href": "https://www.sahpra.org.za/thc-and-cbd-information-page/",
        "label": "SAHPRA: THC and CBD scheduling information, South Africa"
      },
      {
        "href": "https://www.ukad.org.uk/supplement-ingredient-warnings/cbd-cannabidiol",
        "label": "UK Anti-Doping: CBD and cannabinoid contamination risk"
      }
    ]
  },
  {
    "slug": "skin-cream",
    "name": "CBD Skin Cream",
    "kind": "Daily skin care",
    "fact": "CBD · 50 g · labelled THC-free",
    "factNote": "CBD concentration not shown on the front label",
    "route": "External use only · Adults 18+",
    "thc": false,
    "uses": [
      {
        "title": "Dry skin comfort",
        "body": "The cream base may help soften dry skin and support moisturisation, depending on its ingredients."
      },
      {
        "title": "Skin hydration",
        "body": "Regular use of a suitable moisturiser can support the skin barrier and improve comfort."
      },
      {
        "title": "Itching and redness",
        "body": "CBD and related cannabinoids are being investigated for effects on skin inflammation and itch, including in eczema and psoriasis."
      }
    ],
    "context": "The CBD amount, full ingredients and laboratory results have not been supplied. This cream is not an established treatment for eczema, psoriasis, acne or any skin disease; do not substitute it for prescribed therapy.",
    "safety": [
      "Apply only as directed on the label to clean, dry, intact skin; patch-test before first use.",
      "Avoid eyes, wounds and mucous membranes. Stop if redness, burning, itch or irritation worsens.",
      "Keep away from children and pets. Consult a healthcare professional for persistent or severe skin symptoms.",
      "THC-free is a label claim, not an independently verified laboratory result. Athletes should check batch-specific testing and understand contamination risk."
    ],
    "sources": [
      {
        "href": "https://www.canada.ca/en/health-canada/services/drugs-medication/cannabis/information-medical-practitioners/information-health-care-professionals-cannabis-cannabinoids.html",
        "label": "Health Canada: Information for health care professionals on cannabis and cannabinoids, including skin conditions"
      },
      {
        "href": "https://www.fda.gov/consumers/consumer-updates/what-you-need-know-and-what-were-working-find-out-about-products-containing-cannabis-or-cannabis",
        "label": "US FDA: CBD safety, interactions and approved prescription use"
      },
      {
        "href": "https://www.sahpra.org.za/thc-and-cbd-information-page/",
        "label": "SAHPRA: THC and CBD scheduling information, South Africa"
      },
      {
        "href": "https://www.ukad.org.uk/supplement-ingredient-warnings/cbd-cannabidiol",
        "label": "UK Anti-Doping: CBD and cannabinoid contamination risk"
      }
    ]
  },
  {
    "slug": "cbd-balm",
    "name": "CBD Massage Balm",
    "kind": "Massage & local comfort",
    "fact": "CBD · 50 g · labelled THC-free",
    "factNote": "CBD concentration not shown on the front label",
    "route": "External use only · Adults 18+",
    "thc": false,
    "uses": [
      {
        "title": "Muscle tension",
        "body": "Using a balm during gentle massage may help muscles feel relaxed and temporarily more comfortable."
      },
      {
        "title": "Post-activity comfort",
        "body": "Massage can provide a soothing experience after physical activity; CBD-specific recovery benefits have not been established."
      },
      {
        "title": "Localised discomfort",
        "body": "Topical CBD has been investigated in small pain studies, including peripheral neuropathy; findings cannot be generalised to this balm."
      }
    ],
    "context": "The CBD content, complete ingredients and batch testing are not known. The balm is not an established treatment for arthritis, neuropathy or sports injury, and it does not establish accelerated recovery.",
    "safety": [
      "For external use only on intact skin. Follow the pack instructions and patch-test first.",
      "Do not ingest. Avoid eyes, broken skin and mucous membranes. Keep out of reach of children and pets.",
      "Seek medical advice for persistent pain, swelling or injury. Stop if irritation occurs.",
      "Labelled THC-free, but cannabinoid contamination is possible. Athletes should not assume anti-doping safety without verified testing."
    ],
    "sources": [
      {
        "href": "https://pubmed.ncbi.nlm.nih.gov/31793418/",
        "label": "Xu et al.: Topical cannabidiol oil and peripheral neuropathy; small randomised study"
      },
      {
        "href": "https://effectivehealthcare.ahrq.gov/sites/default/files/related_files/cer-250-cannabis-2025-surv-rep-update.pdf",
        "label": "AHRQ: Living systematic review of cannabis and other plant-based treatments for chronic pain (2025 update)"
      },
      {
        "href": "https://www.fda.gov/consumers/consumer-updates/what-you-need-know-and-what-were-working-find-out-about-products-containing-cannabis-or-cannabis",
        "label": "US FDA: CBD safety, interactions and approved prescription use"
      },
      {
        "href": "https://www.ukad.org.uk/supplement-ingredient-warnings/cbd-cannabidiol",
        "label": "UK Anti-Doping: CBD and cannabinoid contamination risk"
      }
    ]
  },
  {
    "slug": "cbd-oil",
    "name": "Greenpath CBD Oil",
    "kind": "Cannabidiol oil",
    "fact": "CBD oil · 15 ml",
    "factNote": "CBD mg/ml, total mg and THC content not confirmed",
    "route": "Confirm route and strength before use",
    "thc": false,
    "uses": [
      {
        "title": "Stress and anxiety",
        "body": "CBD is being investigated for anxiety-related symptoms. Effective formulations, doses and long-term safety vary."
      },
      {
        "title": "Sleep",
        "body": "CBD is being studied in sleep disorders, but benefits are not consistently established."
      },
      {
        "title": "Chronic pain",
        "body": "CBD is being investigated for pain; current evidence does not show a reliable benefit of oral CBD alone for chronic pain."
      }
    ],
    "context": "The photographed front label does not specify concentration, THC content, directions or intended administration route. Do not assume oral use or calculate a dose until the full label and certificate of analysis are verified. Prescription CBD for certain epilepsy syndromes is a different, medically supervised formulation and cannot be replaced by this product.",
    "safety": [
      "Talk to a pharmacist or clinician before systemic use. CBD can interact with medicines, cause drowsiness and affect liver function.",
      "Avoid use in pregnancy and breastfeeding unless specifically advised by a qualified healthcare professional. Do not use in children without specialist supervision.",
      "Do not drive if drowsy or impaired. Avoid combining with alcohol or sedating products without healthcare advice.",
      "Check manufacturer, complete instructions, batch-specific cannabinoid analysis, expiry and SAHPRA status. Athletes should not assume this product is THC-free."
    ],
    "sources": [
      {
        "href": "https://www.fda.gov/consumers/consumer-updates/what-you-need-know-and-what-were-working-find-out-about-products-containing-cannabis-or-cannabis",
        "label": "US FDA: CBD safety, interactions and approved prescription use"
      },
      {
        "href": "https://effectivehealthcare.ahrq.gov/sites/default/files/related_files/cer-250-cannabis-2025-surv-rep-update.pdf",
        "label": "AHRQ: Living systematic review of cannabis and other plant-based treatments for chronic pain (2025 update)"
      },
      {
        "href": "https://www.sahpra.org.za/thc-and-cbd-information-page/",
        "label": "SAHPRA: THC and CBD scheduling information, South Africa"
      },
      {
        "href": "https://www.ukad.org.uk/supplement-ingredient-warnings/cbd-cannabidiol",
        "label": "UK Anti-Doping: CBD and cannabinoid contamination risk"
      }
    ]
  },
  {
    "slug": "massage-oil",
    "name": "CBD Massage Oil",
    "kind": "Massage & relaxation",
    "fact": "CBD massage oil · 50 ml",
    "factNote": "CBD concentration and THC content not confirmed",
    "route": "External massage use only",
    "thc": false,
    "uses": [
      {
        "title": "Massage comfort",
        "body": "An oil provides lubrication and can help create a comfortable massage experience."
      },
      {
        "title": "Relaxation",
        "body": "Gentle massage can promote a sense of relaxation and temporary relief of perceived tension."
      },
      {
        "title": "Post-activity comfort",
        "body": "Massage may feel soothing after activity; CBD-specific effects on tissue repair or recovery are not established."
      }
    ],
    "context": "The CBD quantity, carrier oil, fragrance ingredients and THC content are not visible on the supplied label. Verify the full ingredient list and laboratory certificate. This is not an established treatment for pain, inflammation or sports injury.",
    "safety": [
      "Use only as a topical massage product, according to the full label. Patch-test before use.",
      "Avoid eyes, wounds and irritated skin. Stop if irritation or an allergic reaction develops.",
      "Do not ingest. Keep out of reach of children and pets.",
      "The THC content is not known from the photo. Athletes should consider cannabinoid contamination and seek qualified advice."
    ],
    "sources": [
      {
        "href": "https://pubmed.ncbi.nlm.nih.gov/31793418/",
        "label": "Xu et al.: Topical cannabidiol oil and peripheral neuropathy; small randomised study"
      },
      {
        "href": "https://effectivehealthcare.ahrq.gov/sites/default/files/related_files/cer-250-cannabis-2025-surv-rep-update.pdf",
        "label": "AHRQ: Living systematic review of cannabis and other plant-based treatments for chronic pain (2025 update)"
      },
      {
        "href": "https://www.fda.gov/consumers/consumer-updates/what-you-need-know-and-what-were-working-find-out-about-products-containing-cannabis-or-cannabis",
        "label": "US FDA: CBD safety, interactions and approved prescription use"
      },
      {
        "href": "https://www.ukad.org.uk/supplement-ingredient-warnings/cbd-cannabidiol",
        "label": "UK Anti-Doping: CBD and cannabinoid contamination risk"
      }
    ]
  }
];

/** The products a surface may show: everything in the shop, no THC product on herbalholland.com or in the Google Play app. */
export const guideProducts = (thc: boolean) => GUIDE_PRODUCTS.filter((p) => thc || !p.thc);

