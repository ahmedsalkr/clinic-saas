export interface MasterCatalogItem {
  id: string;
  ar: string;
  en: string;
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
  { id: "blood_pressure", ar: "قياس ضغط الدم", en: "Blood Pressure Measurement" },
  { id: "blood_glucose", ar: "قياس سكر الدم", en: "Blood Glucose Measurement" },
  { id: "temperature", ar: "قياس درجة الحرارة", en: "Temperature Measurement" },
  { id: "oxygen_saturation", ar: "قياس نسبة الأكسجين", en: "Oxygen Saturation Measurement" },
  { id: "ecg", ar: "رسم قلب", en: "Electrocardiogram (ECG)" },
  { id: "holter_monitor", ar: "تركيب جهاز هولتر", en: "Holter Monitor Fitting" },
  { id: "nebulizer_session", ar: "جلسة نيبيولايزر", en: "Nebulizer Session" },
  { id: "oxygen_session", ar: "جلسة أكسجين", en: "Oxygen Therapy Session" },
  { id: "wound_dressing", ar: "غيار جروح", en: "Wound Dressing" },
  { id: "wound_cleaning", ar: "تنظيف جرح", en: "Wound Cleaning" },
  { id: "wound_suturing", ar: "خياطة جرح", en: "Wound Suturing" },
  { id: "suture_removal", ar: "إزالة غرز", en: "Suture Removal" },
  { id: "abscess_drainage", ar: "إزالة دمل", en: "Abscess Drainage" },
  { id: "ear_cleaning", ar: "تنظيف أذن", en: "Ear Cleaning" },
  { id: "ear_wax_removal", ar: "غسيل أذن", en: "Ear Irrigation" },
  { id: "urinary_catheter_insertion", ar: "تركيب قسطرة بولية", en: "Urinary Catheter Insertion" },
  { id: "intramuscular_injection", ar: "حقن عضلي", en: "Intramuscular Injection" },
  { id: "intravenous_injection", ar: "حقن وريدي", en: "Intravenous Injection" },
  { id: "cannula_insertion", ar: "تركيب كانيولا", en: "IV Cannula Insertion" },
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
  { id: "examination_gloves", ar: "قفازات طبية", en: "Examination Gloves" },
  { id: "sterile_gloves", ar: "قفازات معقمة", en: "Sterile Gloves" },
  { id: "medical_mask", ar: "كمامة طبية", en: "Medical Face Mask" },
  { id: "syringe_1ml", ar: "سرنجة 1 مل", en: "1 mL Syringe" },
  { id: "syringe_3ml", ar: "سرنجة 3 مل", en: "3 mL Syringe" },
  { id: "syringe_5ml", ar: "سرنجة 5 مل", en: "5 mL Syringe" },
  { id: "syringe_10ml", ar: "سرنجة 10 مل", en: "10 mL Syringe" },
  { id: "syringe_20ml", ar: "سرنجة 20 مل", en: "20 mL Syringe" },
  { id: "injection_needle", ar: "إبرة حقن", en: "Injection Needle" },
  { id: "iv_cannula_18g", ar: "كانيولا مقاس 18", en: "18G IV Cannula" },
  { id: "iv_cannula_20g", ar: "كانيولا مقاس 20", en: "20G IV Cannula" },
  { id: "iv_cannula_22g", ar: "كانيولا مقاس 22", en: "22G IV Cannula" },
  { id: "iv_cannula_24g", ar: "كانيولا مقاس 24", en: "24G IV Cannula" },
  { id: "iv_infusion_set", ar: "طقم محاليل", en: "IV Infusion Set" },
  { id: "normal_saline", ar: "محلول ملحي", en: "Normal Saline" },
  { id: "glucose_solution", ar: "محلول جلوكوز", en: "Glucose Solution" },
  { id: "medical_antiseptic", ar: "مطهر طبي", en: "Medical Antiseptic" },
  { id: "medical_alcohol", ar: "كحول طبي", en: "Medical Alcohol" },
  { id: "povidone_iodine", ar: "بيتادين", en: "Povidone-Iodine Solution" },
  { id: "hydrogen_peroxide", ar: "ماء أكسجين", en: "Hydrogen Peroxide" },
  { id: "surgical_suture", ar: "خيط جراحي", en: "Surgical Suture" },
  { id: "scalpel_blade", ar: "شفرة مشرط", en: "Scalpel Blade" },
  { id: "surgical_scalpel", ar: "مشرط جراحي", en: "Surgical Scalpel" },
  { id: "glucose_test_strip", ar: "شريط قياس سكر", en: "Blood Glucose Test Strip" },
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
