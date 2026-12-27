export interface MasterCatalogItem {
  id: string;
  ar: string;
  en: string;
  defaultPrice?: number;
}

export type MasterCatalogType = "service" | "lab" | "radiology" | "supply";

export const masterServices: MasterCatalogItem[] = [
  { id: "internal_medicine", ar: "كشف باطنة", en: "Internal Medicine Consultation" },
  { id: "pediatrics", ar: "كشف أطفال", en: "Pediatrics Consultation" },
  { id: "orthopedics", ar: "كشف عظام", en: "Orthopedics Consultation" },
  { id: "cardiology", ar: "كشف قلب", en: "Cardiology Consultation" },
  { id: "dermatology", ar: "كشف جلدية", en: "Dermatology Consultation" },
  { id: "ent", ar: "كشف أنف وأذن وحنجرة", en: "Ear, Nose and Throat Consultation" },
  { id: "obstetrics_gynecology", ar: "كشف نساء وتوليد", en: "Obstetrics and Gynecology Consultation" },
  { id: "general_surgery", ar: "كشف جراحة عامة", en: "General Surgery Consultation" },
  { id: "neurology", ar: "كشف مخ وأعصاب", en: "Neurology Consultation" },
  { id: "ophthalmology", ar: "كشف عيون", en: "Ophthalmology Consultation" },
  { id: "urology", ar: "كشف مسالك بولية", en: "Urology Consultation" },
  { id: "psychiatry", ar: "كشف نفسية وعصبية", en: "Psychiatry Consultation" },
  { id: "dentistry", ar: "كشف أسنان", en: "Dental Consultation" },
  { id: "physical_therapy_consultation", ar: "كشف علاج طبيعي", en: "Physical Therapy Consultation" },
  { id: "general_consultation", ar: "استشارة طبية", en: "General Medical Consultation" },
  { id: "follow_up", ar: "متابعة طبية", en: "Follow-up Visit" },
  { id: "blood_pressure", ar: "قياس ضغط الدم", en: "Blood Pressure Measurement", defaultPrice: 5 },
  { id: "blood_glucose", ar: "قياس سكر الدم", en: "Blood Glucose Measurement", defaultPrice: 25 },
  { id: "temperature", ar: "قياس درجة الحرارة", en: "Temperature Measurement" },
  { id: "oxygen_saturation", ar: "قياس نسبة الأكسجين", en: "Oxygen Saturation Measurement" },
  { id: "ecg", ar: "رسم قلب", en: "Electrocardiogram (ECG)", defaultPrice: 100 },
  { id: "holter_monitor", ar: "تركيب جهاز هولتر", en: "Holter Monitor Fitting" },
  { id: "nebulizer_session", ar: "جلسة نيبيولايزر", en: "Nebulizer Session", defaultPrice: 35 },
  { id: "oxygen_session", ar: "جلسة أكسجين", en: "Oxygen Therapy Session" },
  { id: "wound_dressing", ar: "غيار جروح", en: "Wound Dressing", defaultPrice: 40 },
  { id: "wound_cleaning", ar: "تنظيف جرح", en: "Wound Cleaning", defaultPrice: 40 },
  { id: "wound_suturing", ar: "خياطة جرح", en: "Wound Suturing" },
  { id: "normal_stitches", ar: "غرز عاديه", en: "Normal Stitches", defaultPrice: 40 },
  { id: "suture_removal", ar: "إزالة غرز", en: "Suture Removal", defaultPrice: 50 },
  { id: "abscess_drainage", ar: "إزالة دمل", en: "Abscess Drainage" },
  { id: "ear_cleaning", ar: "تنظيف أذن", en: "Ear Cleaning" },
  { id: "ear_wax_removal", ar: "غسيل أذن", en: "Ear Irrigation" },
  { id: "nasal_wash", ar: "غسيل انف", en: "Nasal Wash", defaultPrice: 20 },
  { id: "urinary_catheter_insertion", ar: "تركيب قسطرة بولية", en: "Urinary Catheter Insertion" },
  { id: "intramuscular_injection", ar: "حقن عضلي", en: "Intramuscular Injection", defaultPrice: 5 },
  { id: "intravenous_injection", ar: "حقن وريدي", en: "Intravenous Injection", defaultPrice: 10 },
  { id: "subcutaneous_injection", ar: "حقن تحت الجلد", en: "Subcutaneous Injection", defaultPrice: 10 },
  { id: "cannula_insertion", ar: "تركيب كانيولا", en: "IV Cannula Insertion", defaultPrice: 40 },
  { id: "iv_fluid_follow_up", ar: "متابعه محلول", en: "IV Fluid Follow-up", defaultPrice: 100 },
  { id: "bandage_change", ar: "تغيير ضمادة", en: "Bandage Change" },
  { id: "physical_therapy_session", ar: "جلسة علاج طبيعي", en: "Physical Therapy Session" },
  { id: "eeg", ar: "رسم مخ", en: "Electroencephalogram (EEG)" },
  { id: "superficial_foreign_body_removal", ar: "إزالة جسم غريب سطحي", en: "Superficial Foreign Body Removal" },
];

export const masterLabs: MasterCatalogItem[] = [
  { id: "cbc", ar: "صورة دم كاملة CBC", en: "Complete Blood Count (CBC)" },
  { id: "esr", ar: "سرعة ترسيب ESR", en: "Erythrocyte Sedimentation Rate (ESR)" },
  { id: "fasting_glucose", ar: "سكر صائم", en: "Fasting Blood Glucose" },
  { id: "postprandial_glucose", ar: "سكر بعد الأكل بساعتين", en: "Two-Hour Postprandial Glucose" },
  { id: "random_glucose", ar: "سكر عشوائي", en: "Random Blood Glucose" },
  { id: "hba1c", ar: "الهيموجلوبين السكري HbA1c", en: "Glycated Hemoglobin (HbA1c)" },
  { id: "liver_function_tests", ar: "وظائف كبد", en: "Liver Function Tests" },
  { id: "kidney_function_tests", ar: "وظائف كلى", en: "Kidney Function Tests" },
  { id: "urea", ar: "يوريا", en: "Urea" },
  { id: "creatinine", ar: "كرياتينين", en: "Creatinine" },
  { id: "uric_acid", ar: "حمض اليوريك", en: "Uric Acid" },
  { id: "lipid_profile", ar: "دهون الدم كاملة", en: "Lipid Profile" },
  { id: "total_cholesterol", ar: "كوليسترول كلي", en: "Total Cholesterol" },
  { id: "triglycerides", ar: "دهون ثلاثية", en: "Triglycerides" },
  { id: "urinalysis", ar: "تحليل بول كامل", en: "Complete Urinalysis" },
  { id: "urine_culture", ar: "مزرعة بول", en: "Urine Culture" },
  { id: "stool_analysis", ar: "تحليل براز كامل", en: "Complete Stool Analysis" },
  { id: "stool_culture", ar: "مزرعة براز", en: "Stool Culture" },
  { id: "serum_pregnancy_test", ar: "اختبار حمل بالدم", en: "Serum Pregnancy Test" },
  { id: "urine_pregnancy_test", ar: "اختبار حمل بالبول", en: "Urine Pregnancy Test" },
  { id: "tsh", ar: "هرمون الغدة الدرقية TSH", en: "Thyroid-Stimulating Hormone (TSH)" },
  { id: "thyroid_profile", ar: "هرمونات الغدة الدرقية", en: "Thyroid Hormone Profile" },
  { id: "vitamin_d", ar: "فيتامين د", en: "Vitamin D" },
  { id: "vitamin_b12", ar: "فيتامين ب12", en: "Vitamin B12" },
  { id: "iron_studies", ar: "حديد ومخزون الحديد", en: "Iron Studies and Ferritin" },
  { id: "calcium", ar: "كالسيوم", en: "Calcium" },
  { id: "magnesium", ar: "ماغنسيوم", en: "Magnesium" },
  { id: "electrolytes", ar: "صوديوم وبوتاسيوم", en: "Sodium and Potassium" },
  { id: "pt_inr", ar: "سيولة الدم PT و INR", en: "Prothrombin Time (PT) and INR" },
  { id: "aptt", ar: "زمن الثرومبوبلاستين PTT", en: "Activated Partial Thromboplastin Time (aPTT)" },
  { id: "blood_group", ar: "فصيلة الدم", en: "Blood Group" },
  { id: "rh_factor", ar: "عامل ريسس", en: "Rh Factor" },
  { id: "hepatitis_b", ar: "فيروس التهاب الكبد B", en: "Hepatitis B Test" },
  { id: "hepatitis_c", ar: "فيروس التهاب الكبد C", en: "Hepatitis C Test" },
  { id: "antibody_test", ar: "تحليل الأجسام المضادة", en: "Antibody Test" },
  { id: "h_pylori_test", ar: "تحليل جرثومة المعدة", en: "Helicobacter pylori Test" },
  { id: "h_pylori_stool_antigen", ar: "مستضد جرثومة المعدة بالبراز", en: "H. pylori Stool Antigen" },
  { id: "fecal_occult_blood", ar: "تحليل براز للدم الخفي", en: "Fecal Occult Blood Test" },
  { id: "semen_analysis", ar: "تحليل سائل منوي", en: "Semen Analysis" },
  { id: "cardiac_enzymes", ar: "إنزيمات القلب", en: "Cardiac Enzymes" },
  { id: "crp", ar: "بروتين سي التفاعلي CRP", en: "C-Reactive Protein (CRP)" },
  { id: "mediterranean_fever", ar: "حمى البحر المتوسط", en: "Familial Mediterranean Fever Test" },
  { id: "blood_gas", ar: "تحليل غازات الدم", en: "Blood Gas Analysis" },
  { id: "throat_swab", ar: "مسحة حلق", en: "Throat Swab" },
];

export const masterRadiology: MasterCatalogItem[] = [
  { id: "x_ray", ar: "أشعة سينية", en: "X-ray" },
  { id: "ultrasound", ar: "سونار", en: "Ultrasound Scan" },
  { id: "ct_scan", ar: "أشعة مقطعية CT", en: "CT Scan" },
  { id: "mri_scan", ar: "رنين مغناطيسي MRI", en: "MRI Scan" },
];

export const masterSupplies: MasterCatalogItem[] = [
  { id: "medical_gauze", ar: "شاش طبي", en: "Medical Gauze" },
  { id: "medical_cotton", ar: "قطن طبي", en: "Medical Cotton" },
  { id: "gauze_dressing", ar: "ضمادة شاش", en: "Gauze Dressing" },
  { id: "medical_tape", ar: "لاصق طبي", en: "Medical Tape" },
  { id: "examination_gloves", ar: "قفازات طبية", en: "Examination Gloves", defaultPrice: 5 },
  { id: "sterile_gloves", ar: "قفازات معقمة", en: "Sterile Gloves" },
  { id: "medical_mask", ar: "كمامة طبية", en: "Medical Face Mask" },
  { id: "syringe_1ml", ar: "سرنجة 1 مل", en: "1 mL Syringe", defaultPrice: 5 },
  { id: "syringe_3ml", ar: "سرنجة 3 مل", en: "3 mL Syringe", defaultPrice: 5 },
  { id: "syringe_5ml", ar: "سرنجة 5 مل", en: "5 mL Syringe", defaultPrice: 5 },
  { id: "syringe_10ml", ar: "سرنجة 10 مل", en: "10 mL Syringe", defaultPrice: 10 },
  { id: "syringe_20ml", ar: "سرنجة 20 مل", en: "20 mL Syringe", defaultPrice: 20 },
  { id: "injection_needle", ar: "إبرة حقن", en: "Injection Needle" },
  { id: "iv_cannula_18g", ar: "كانيولا مقاس 18", en: "18G IV Cannula" },
  { id: "iv_cannula_20g", ar: "كانيولا مقاس 20", en: "20G IV Cannula" },
  { id: "iv_cannula_22g", ar: "كانيولا مقاس 22", en: "22G IV Cannula" },
  { id: "iv_cannula_24g", ar: "كانيولا مقاس 24", en: "24G IV Cannula" },
  { id: "iv_infusion_set", ar: "طقم محاليل", en: "IV Infusion Set", defaultPrice: 20 },
  { id: "normal_saline", ar: "محلول ملحي", en: "Normal Saline", defaultPrice: 30 },
  { id: "glucose_solution", ar: "محلول جلوكوز", en: "Glucose Solution", defaultPrice: 30 },
  { id: "medical_antiseptic", ar: "مطهر طبي", en: "Medical Antiseptic" },
  { id: "medical_alcohol", ar: "كحول طبي", en: "Medical Alcohol" },
  { id: "povidone_iodine", ar: "بيتادين", en: "Povidone-Iodine Solution" },
  { id: "hydrogen_peroxide", ar: "ماء أكسجين", en: "Hydrogen Peroxide" },
  { id: "surgical_suture", ar: "خيط جراحي", en: "Surgical Suture" },
  { id: "scalpel_blade", ar: "شفرة مشرط", en: "Scalpel Blade", defaultPrice: 10 },
  { id: "surgical_scalpel", ar: "مشرط جراحي", en: "Surgical Scalpel", defaultPrice: 10 },
  { id: "glucose_test_strip", ar: "شريط قياس سكر", en: "Blood Glucose Test Strip", defaultPrice: 25 },
  { id: "insulin_pen_needle", ar: "إبرة قلم إنسولين", en: "Insulin Pen Needle" },
  { id: "glucose_lancet", ar: "لانست سكر", en: "Glucose Lancet" },
  { id: "thermometer", ar: "ترمومتر", en: "Thermometer" },
  { id: "thermometer_cover", ar: "غطاء ترمومتر", en: "Thermometer Probe Cover" },
  { id: "compression_bandage", ar: "رباط ضاغط", en: "Compression Bandage" },
  { id: "gauze_bandage", ar: "رباط شاش", en: "Gauze Bandage" },
  { id: "urine_collection_bag", ar: "كيس جمع بول", en: "Urine Collection Bag" },
  { id: "urinary_catheter", ar: "قسطرة بولية", en: "Urinary Catheter" },
  { id: "medical_waste_bag", ar: "كيس نفايات طبية", en: "Medical Waste Bag" },
  { id: "disposable_bed_sheet", ar: "غطاء سرير طبي", en: "Disposable Bed Sheet" },
  { id: "shoe_cover", ar: "غطاء حذاء طبي", en: "Disposable Shoe Cover" },
  { id: "surgical_cap", ar: "غطاء رأس طبي", en: "Disposable Surgical Cap" },
  { id: "cold_pack", ar: "كمادة باردة", en: "Cold Pack" },
  { id: "hot_pack", ar: "كمادة ساخنة", en: "Hot Pack" },
  { id: "nebulizer_filter", ar: "فلتر جهاز نيبيولايزر", en: "Nebulizer Filter" },
  { id: "oxygen_mask", ar: "ماسك أكسجين", en: "Oxygen Mask" },
  { id: "oxygen_tubing", ar: "أنبوبة أكسجين", en: "Oxygen Tubing" },
  { id: "ear_cotton_swab", ar: "قطن أذن", en: "Ear Cotton Swab" },
  { id: "tongue_depressor", ar: "عود فحص الحلق", en: "Tongue Depressor" },
  { id: "urine_sample_cup", ar: "كوب عينة بول", en: "Urine Sample Cup" },
  { id: "stool_sample_container", ar: "عبوة عينة براز", en: "Stool Sample Container" },
  { id: "blood_collection_tube", ar: "أنبوبة سحب دم", en: "Blood Collection Tube" },
  { id: "blood_collection_needle", ar: "إبرة سحب دم", en: "Blood Collection Needle" },
  { id: "tourniquet", ar: "رباط سحب عينات", en: "Phlebotomy Tourniquet" },
  { id: "sharps_container", ar: "حاوية أدوات حادة", en: "Sharps Disposal Container" },
  { id: "atrovent", ar: "اتروفنت", en: "Atrovent", defaultPrice: 20 },
  { id: "avel", ar: "افيل", en: "Avel", defaultPrice: 20 },
  { id: "engamol", ar: "انجكمول", en: "Engamol", defaultPrice: 75 },
  { id: "belmocort", ar: "بلمكورت", en: "Belmocort", defaultPrice: 40 },
  { id: "gastro", ar: "جاسترو", en: "Gastro", defaultPrice: 20 },
  { id: "gypsona_10", ar: "جبسونا 10", en: "Gypsona 10", defaultPrice: 70 },
  { id: "gypsona_15", ar: "جبسونا 15", en: "Gypsona 15", defaultPrice: 100 },
  { id: "gypsona_7_5", ar: "جبسونا 7.5", en: "Gypsona 7.5", defaultPrice: 40 },
  { id: "danst_4", ar: "دانست 4", en: "Danst 4", defaultPrice: 35 },
  { id: "danst_8", ar: "دانست 8", en: "Danst 8", defaultPrice: 55 },
  { id: "dexa", ar: "ديكسا", en: "Dexa", defaultPrice: 20 },
  { id: "spasmofree", ar: "سبازموفري", en: "Spasmofree", defaultPrice: 20 },
  { id: "spasmofen", ar: "سبازموفين", en: "Spasmofen", defaultPrice: 20 },
  { id: "soft_10", ar: "سوفت 10", en: "Soft 10", defaultPrice: 35 },
  { id: "soft_15", ar: "سوفت 15", en: "Soft 15", defaultPrice: 40 },
  { id: "compressor_10", ar: "ضاغط 10", en: "Compressor 10", defaultPrice: 35 },
  { id: "compressor_15", ar: "ضاغط 15", en: "Compressor 15", defaultPrice: 40 },
  { id: "compressor_6", ar: "ضاغط 6", en: "Compressor 6", defaultPrice: 30 },
  { id: "farcollin", ar: "فاركولين", en: "Farcollin", defaultPrice: 1 },
  { id: "voltaren", ar: "فولتارين", en: "Voltaren", defaultPrice: 20 },
  { id: "iv_cannula_generic", ar: "كانيولا", en: "IV Cannula", defaultPrice: 20 },
  { id: "iv_cannula_pink", ar: "كانيولا بينك", en: "Pink IV Cannula", defaultPrice: 20 },
  { id: "iv_cannula_blue", ar: "كانيولا زرقاء", en: "Blue IV Cannula", defaultPrice: 20 },
  { id: "iv_cannula_yellow", ar: "كانيولا صفراء", en: "Yellow IV Cannula", defaultPrice: 20 },
  { id: "small_mask", ar: "ماسك صغير", en: "Small Mask", defaultPrice: 40 },
  { id: "large_mask", ar: "ماسك كبير", en: "Large Mask", defaultPrice: 40 },
  { id: "hydrocortisone", ar: "هايدرو كرتيزول", en: "Hydrocortisone", defaultPrice: 55 },
];

export function getMasterCatalogItem(
  type: MasterCatalogType,
  id: string,
): MasterCatalogItem | undefined {
  const items =
    type === "service"
      ? masterServices
      : type === "lab"
        ? masterLabs
        : type === "radiology"
          ? masterRadiology
          : masterSupplies;
  return items.find((item) => item.id === id);
}

export function findMasterCatalogItemByName(
  type: MasterCatalogType,
  name: string,
): MasterCatalogItem | undefined {
  const items =
    type === "service"
      ? masterServices
      : type === "lab"
        ? masterLabs
        : type === "radiology"
          ? masterRadiology
          : masterSupplies;
  return items.find((item) => item.ar === name || item.en === name);
}
