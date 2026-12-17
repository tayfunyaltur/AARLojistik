export const UserRole = {
  ADMIN: 'ADMIN',
  OPERATOR: 'OPERATOR',
  ACCOUNTING: 'ACCOUNTING',
  VIEWER: 'VIEWER',
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const USER_ROLES = [
  UserRole.ADMIN,
  UserRole.OPERATOR,
  UserRole.ACCOUNTING,
  UserRole.VIEWER,
] as const;

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Yönetici',
  OPERATOR: 'Operasyon',
  ACCOUNTING: 'Muhasebe',
  VIEWER: 'İzleyici',
};

export const TripStatus = {
  PLANNED: 'PLANNED',
  IN_TRANSIT: 'IN_TRANSIT',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type TripStatus = (typeof TripStatus)[keyof typeof TripStatus];

export const TRIP_STATUSES = [
  TripStatus.PLANNED,
  TripStatus.IN_TRANSIT,
  TripStatus.COMPLETED,
  TripStatus.CANCELLED,
] as const;

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  PLANNED: 'Planlandı',
  IN_TRANSIT: 'Yolda',
  COMPLETED: 'Tamamlandı',
  CANCELLED: 'İptal Edildi',
};

export const InvoicePaymentStatus = {
  UNPAID: 'UNPAID',
  PARTIAL: 'PARTIAL',
  PAID: 'PAID',
  OVERDUE: 'OVERDUE',
  CANCELLED: 'CANCELLED',
} as const;
export type InvoicePaymentStatus =
  (typeof InvoicePaymentStatus)[keyof typeof InvoicePaymentStatus];

export const INVOICE_PAYMENT_STATUSES = [
  InvoicePaymentStatus.UNPAID,
  InvoicePaymentStatus.PARTIAL,
  InvoicePaymentStatus.PAID,
  InvoicePaymentStatus.OVERDUE,
  InvoicePaymentStatus.CANCELLED,
] as const;

export const INVOICE_PAYMENT_STATUS_LABELS: Record<InvoicePaymentStatus, string> = {
  UNPAID: 'Ödenmedi',
  PARTIAL: 'Kısmi Ödendi',
  PAID: 'Ödendi',
  OVERDUE: 'Vadesi Geçti',
  CANCELLED: 'İptal Edildi',
};

export const ExpenseType = {
  VEHICLE: 'VEHICLE',
  TRIP: 'TRIP',
  GENERAL: 'GENERAL',
} as const;
export type ExpenseType = (typeof ExpenseType)[keyof typeof ExpenseType];

export const EXPENSE_TYPES = [
  ExpenseType.VEHICLE,
  ExpenseType.TRIP,
  ExpenseType.GENERAL,
] as const;

export const EXPENSE_TYPE_LABELS: Record<ExpenseType, string> = {
  VEHICLE: 'Araç Gideri',
  TRIP: 'Sefer Gideri',
  GENERAL: 'Genel Gider',
};

export const ExpenseCategory = {
  FUEL: 'FUEL',
  TOLL: 'TOLL',
  MAINTENANCE: 'MAINTENANCE',
  TIRE: 'TIRE',
  INSURANCE: 'INSURANCE',
  MTV_TAX: 'MTV_TAX',
  INSPECTION: 'INSPECTION',
  FINE: 'FINE',
  PARKING: 'PARKING',
  DRIVER_EXPENSE: 'DRIVER_EXPENSE',
  LOADING_UNLOADING: 'LOADING_UNLOADING',
  OFFICE: 'OFFICE',
  OTHER: 'OTHER',
} as const;
export type ExpenseCategory =
  (typeof ExpenseCategory)[keyof typeof ExpenseCategory];

export const EXPENSE_CATEGORIES = [
  ExpenseCategory.FUEL,
  ExpenseCategory.TOLL,
  ExpenseCategory.MAINTENANCE,
  ExpenseCategory.TIRE,
  ExpenseCategory.INSURANCE,
  ExpenseCategory.MTV_TAX,
  ExpenseCategory.INSPECTION,
  ExpenseCategory.FINE,
  ExpenseCategory.PARKING,
  ExpenseCategory.DRIVER_EXPENSE,
  ExpenseCategory.LOADING_UNLOADING,
  ExpenseCategory.OFFICE,
  ExpenseCategory.OTHER,
] as const;

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  FUEL: 'Yakıt',
  TOLL: 'Otoyol / Köprü',
  MAINTENANCE: 'Bakım / Onarım',
  TIRE: 'Lastik',
  INSURANCE: 'Sigorta / Kasko',
  MTV_TAX: 'MTV / Vergi',
  INSPECTION: 'Muayene',
  FINE: 'Trafik Cezası',
  PARKING: 'Otopark / Garaj',
  DRIVER_EXPENSE: 'Sürücü Masrafı',
  LOADING_UNLOADING: 'Yükleme / Boşaltma',
  OFFICE: 'Ofis / Genel Yönetim',
  OTHER: 'Diğer',
};

export const ExpenseDocType = {
  INVOICED: 'INVOICED',
  UNINVOICED: 'UNINVOICED',
  UNSPECIFIED: 'UNSPECIFIED',
} as const;
export type ExpenseDocType =
  (typeof ExpenseDocType)[keyof typeof ExpenseDocType];

export const EXPENSE_DOC_TYPES = [
  ExpenseDocType.INVOICED,
  ExpenseDocType.UNINVOICED,
  ExpenseDocType.UNSPECIFIED,
] as const;

export const EXPENSE_DOC_TYPE_LABELS: Record<ExpenseDocType, string> = {
  INVOICED: 'Faturalı',
  UNINVOICED: 'Faturasız',
  UNSPECIFIED: 'Belirsiz',
};

export const ExpenseAutoSourceType = {
  TRIP_DRIVER_BONUS: 'TRIP_DRIVER_BONUS',
  TRIP_FUEL: 'TRIP_FUEL',
} as const;
export type ExpenseAutoSourceType =
  (typeof ExpenseAutoSourceType)[keyof typeof ExpenseAutoSourceType];

export const EXPENSE_AUTO_SOURCE_TYPES = [
  ExpenseAutoSourceType.TRIP_DRIVER_BONUS,
  ExpenseAutoSourceType.TRIP_FUEL,
] as const;

export const EXPENSE_AUTO_SOURCE_LABELS: Record<ExpenseAutoSourceType, string> = {
  TRIP_DRIVER_BONUS: 'Sefer Primi',
  TRIP_FUEL: 'Sefer Yakıtı',
};

export const CustomerType = {
  MUSTERI: 'MUSTERI',
  TEDARIKCI: 'TEDARIKCI',
  MUSTERI_TEDARIKCI: 'MUSTERI_TEDARIKCI',
} as const;
export type CustomerType = (typeof CustomerType)[keyof typeof CustomerType];

export const CUSTOMER_TYPES = [
  CustomerType.MUSTERI,
  CustomerType.TEDARIKCI,
  CustomerType.MUSTERI_TEDARIKCI,
] as const;

export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  MUSTERI: 'Müşteri',
  TEDARIKCI: 'Tedarikçi',
  MUSTERI_TEDARIKCI: 'Müşteri / Tedarikçi',
};

export const CustomerPaymentDirection = {
  INCOMING: 'INCOMING',
  OUTGOING: 'OUTGOING',
} as const;
export type CustomerPaymentDirection =
  (typeof CustomerPaymentDirection)[keyof typeof CustomerPaymentDirection];

export const CUSTOMER_PAYMENT_DIRECTIONS = [
  CustomerPaymentDirection.INCOMING,
  CustomerPaymentDirection.OUTGOING,
] as const;

export const CUSTOMER_PAYMENT_DIRECTION_LABELS: Record<CustomerPaymentDirection, string> = {
  INCOMING: 'Tahsilat',
  OUTGOING: 'Ödeme',
};

export const CustomerPaymentMethod = {
  STANDARD: 'STANDARD',
  FUEL_OFFSET: 'FUEL_OFFSET',
  NAKIT: 'NAKIT',
  KREDI_KARTI: 'KREDI_KARTI',
  HAVALE_EFT: 'HAVALE_EFT',
  CARI_MAHSUP: 'CARI_MAHSUP',
} as const;
export type CustomerPaymentMethod =
  (typeof CustomerPaymentMethod)[keyof typeof CustomerPaymentMethod];

export const CUSTOMER_PAYMENT_METHODS = [
  CustomerPaymentMethod.STANDARD,
  CustomerPaymentMethod.FUEL_OFFSET,
  CustomerPaymentMethod.NAKIT,
  CustomerPaymentMethod.KREDI_KARTI,
  CustomerPaymentMethod.HAVALE_EFT,
  CustomerPaymentMethod.CARI_MAHSUP,
] as const;

export const CUSTOMER_PAYMENT_METHOD_LABELS: Record<CustomerPaymentMethod, string> = {
  STANDARD: 'Tahsilat',
  FUEL_OFFSET: 'Yakıt Mahsubu',
  NAKIT: 'Nakit',
  KREDI_KARTI: 'Kredi Kartı',
  HAVALE_EFT: 'Banka / Havale-EFT',
  CARI_MAHSUP: 'Cari Mahsup',
};

export const ExpensePaymentStatus = {
  ODENDI: 'ODENDI',
  ODENMEDI: 'ODENMEDI',
} as const;
export type ExpensePaymentStatus =
  (typeof ExpensePaymentStatus)[keyof typeof ExpensePaymentStatus];

export const EXPENSE_PAYMENT_STATUSES = [
  ExpensePaymentStatus.ODENDI,
  ExpensePaymentStatus.ODENMEDI,
] as const;

export const EXPENSE_PAYMENT_STATUS_LABELS: Record<ExpensePaymentStatus, string> = {
  ODENDI: 'Ödendi',
  ODENMEDI: 'Ödenmedi (Açık Hesap)',
};

export const ExpensePaymentMethod = {
  NAKIT: 'NAKIT',
  KREDI_KARTI: 'KREDI_KARTI',
  HAVALE_EFT: 'HAVALE_EFT',
  CARI_MAHSUP: 'CARI_MAHSUP',
} as const;
export type ExpensePaymentMethod =
  (typeof ExpensePaymentMethod)[keyof typeof ExpensePaymentMethod];

export const EXPENSE_PAYMENT_METHODS = [
  ExpensePaymentMethod.NAKIT,
  ExpensePaymentMethod.KREDI_KARTI,
  ExpensePaymentMethod.HAVALE_EFT,
  ExpensePaymentMethod.CARI_MAHSUP,
] as const;

export const EXPENSE_PAYMENT_METHOD_LABELS: Record<ExpensePaymentMethod, string> = {
  NAKIT: 'Nakit',
  KREDI_KARTI: 'Kredi Kartı',
  HAVALE_EFT: 'Banka / Havale-EFT',
  CARI_MAHSUP: 'Cari Mahsup',
};

export const DriverLedgerType = {
  SALARY_ACCRUAL: 'SALARY_ACCRUAL',
  TRIP_BONUS: 'TRIP_BONUS',
  PER_DIEM: 'PER_DIEM',
  ADVANCE: 'ADVANCE',
  SALARY_PAYMENT: 'SALARY_PAYMENT',
  DEDUCTION: 'DEDUCTION',
} as const;
export type DriverLedgerType =
  (typeof DriverLedgerType)[keyof typeof DriverLedgerType];

export const DRIVER_LEDGER_TYPES = [
  DriverLedgerType.SALARY_ACCRUAL,
  DriverLedgerType.TRIP_BONUS,
  DriverLedgerType.PER_DIEM,
  DriverLedgerType.ADVANCE,
  DriverLedgerType.SALARY_PAYMENT,
  DriverLedgerType.DEDUCTION,
] as const;

export const DRIVER_LEDGER_TYPE_LABELS: Record<DriverLedgerType, string> = {
  SALARY_ACCRUAL: 'Maaş Tahakkuku',
  TRIP_BONUS: 'Sefer Primi',
  PER_DIEM: 'Harcırah',
  ADVANCE: 'Avans',
  SALARY_PAYMENT: 'Maaş Ödemesi',
  DEDUCTION: 'Kesinti',
};

export const ReportPeriodMode = {
  MONTHLY: 'MONTHLY',
  QUARTERLY: 'QUARTERLY',
  YEARLY: 'YEARLY',
  CUSTOM: 'CUSTOM',
} as const;
export type ReportPeriodMode =
  (typeof ReportPeriodMode)[keyof typeof ReportPeriodMode];

export const REPORT_PERIOD_MODES = [
  ReportPeriodMode.MONTHLY,
  ReportPeriodMode.QUARTERLY,
  ReportPeriodMode.YEARLY,
  ReportPeriodMode.CUSTOM,
] as const;

export const REPORT_PERIOD_MODE_LABELS: Record<ReportPeriodMode, string> = {
  MONTHLY: 'Aylık',
  QUARTERLY: 'Çeyreklik',
  YEARLY: 'Yıllık',
  CUSTOM: 'Özel Aralık',
};

export const WithholdMode = {
  AUTO: 'auto',
  APPLY: 'apply',
  NONE: 'none',
} as const;
export type WithholdMode = (typeof WithholdMode)[keyof typeof WithholdMode];

export const WITHHOLD_MODES = [
  WithholdMode.AUTO,
  WithholdMode.APPLY,
  WithholdMode.NONE,
] as const;

export const WITHHOLD_MODE_LABELS: Record<WithholdMode, string> = {
  auto: 'Otomatik',
  apply: 'Uygula (2/10)',
  none: 'Uygulama',
};

export const VAT_RATES = [0, 1, 10, 20] as const;
export type VatRate = (typeof VAT_RATES)[number];
