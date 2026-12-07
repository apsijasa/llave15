/** Forma del informe congelado que reciben los componentes; refleja `ReportSnapshot` sin importar `src/server/**`. */
export type ReportPhoto = { photoId: string; thumbKey: string };

export interface ReportViewSnapshot {
  version: 1;
  orderNumber: string;
  customerFirstName: string;
  bike: {
    brand: string;
    model: string;
    year: number | null;
    type: string;
    size: string | null;
    color: string | null;
    serialNumber: string | null;
    kmNoted: number | null;
  };
  receivedAt: string | null;
  deliveredAt: string | null;
  diagnosis: string | null;
  workDone: { description: string; quantity: number }[];
  problemsFound: { item: string; result: "revisar" | "malo"; note: string | null }[];
  componentsReplaced: {
    componentType: string;
    brand: string;
    model: string;
    replaces: string | null;
  }[];
  photosBefore: ReportPhoto[];
  photosAfter: ReportPhoto[];
  recommendations: string;
  nextChecks: string;
  rejectedWork: { description: string; recommendation: string; decidedAt: string }[];
  totalClp: number;
  subtotalClp?: number;
  vatClp?: number;
  vatRatePercent?: number;
}

export interface ReportBrand {
  name: string;
  addressShort: string;
  email: string;
  phone?: string;
  phoneDisplay: string;
  certifications: readonly string[];
  logoPath: string | null;
}

export interface ReportPlan {
  nextMaintenanceDate: string | null;
  nextMaintenanceNote: string;
}
