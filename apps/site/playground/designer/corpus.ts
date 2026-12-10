/**
 * Labels as real systems write them, for the designer's robustness test: what
 * a person pastes into the viewer is rarely tidy. Each one is something seen
 * in the wild or a documented pattern: ERP output on one line, Windows line
 * endings, ^FT-built labels, rotated text, stored formats, units and home
 * offsets, every barcode family, mirrored and inverted labels, and labels that
 * are simply broken.
 */
type Sample = {
  name: string;
  zpl: string;
  widthMm?: number;
  heightMm?: number;
  dpmm?: number;
};

const samples: Sample[] = [
  {
    name: "ERP output on one line",
    zpl: "^XA^CI28^PW812^LL1218^LH0,0^FO50,50^A0N,50,50^FH^FDCaf_C3_A9 M_C3_BCller^FS^FO50,120^A0N,30,30^FDOrder 0042-17^FS^FO50,200^BY3^BCN,120,Y,N,N^FD0042-17^FS^FO50,400^GB700,3,3^FS^PQ2,0,1,Y^XZ",
  },
  {
    name: "Windows line endings and tabs",
    zpl: "^XA\r\n^CF0,40\r\n\t^FO40,40^FDLine one^FS\r\n\t^FO40,100^FDLine two^FS\r\n^FO40,160^GB300,80,4^FS\r\n^XZ\r\n",
  },
  {
    name: "FT-built label",
    zpl: "^XA^CFA,30^FT50,100^FDName^FS^FT50,150^A0N,40,40^FDJohn Doe^FS^FT50,300^BY2^BCN,80,N,N,N^FD123456789^FS^FT400,300^BQN,2,5^FDMA,hello^FS^FT50,450^GB200,2,2^FS^XZ",
  },
  {
    name: "Rotated fields",
    zpl: "^XA^FWR^FO50,50^A0,40,40^FDRotated right^FS^FO150,50^A0B,30,30^FDBlock rotated^FS^FWN^FO300,60^A0N,30,30^FDNormal^FS^FO300,120^A0I,30,30^FDInverted^FS^FO700,50^A0R,30,30^FDR^FS^XZ",
  },
  {
    name: "Stored format and recalls",
    zpl: "^XA^DFR:TAG.ZPL^FS^FO30,30^A0N,40,40^FN1^FS^FO30,90^A0N,30,30^FN2^FS^FO30,150^BCN,60,N,N,N^FN3^FS^XZ^XA^XFR:TAG.ZPL^FN1^FDWidget A^FS^FN2^FDShelf 4^FS^FN3^FD111^FS^XZ^XA^XFR:TAG.ZPL^FN1^FDWidget B^FS^FN2^FDShelf 9^FS^FN3^FD222^FS^XZ",
  },
  {
    name: "Millimeter units with a label home",
    zpl: "^XA^MUM^LH5,5^FO2,2^A0N,5,5^FDMetric label^FS^FO2,10^GB40,0.4,0.4^FS^FO2,14^BY2^BCN,12,Y,N,N^FD2024-0001^FS^XZ",
    widthMm: 50,
    heightMm: 30,
  },
  {
    name: "Inch units",
    zpl: "^XA^MUI^FO0.25,0.25^A0N,0.2,0.2^FDInches^FS^FO0.25,0.6^GB2,0.02,0.02^FS^XZ",
    widthMm: 76.2,
    heightMm: 50.8,
  },
  {
    name: "Text blocks, justification and reverse",
    zpl: "^XA^PW812^FO50,50^FB700,4,10,J,0^A0N,30,30^FDThis is a long paragraph that wraps over several lines inside a field block and is justified.^FS^FO50,300^GB700,60,60^FS^FO60,310^FR^A0N,40,40^FDREVERSED^FS^FO50,400,1^A0N,30,30^FDRight aligned^FS^XZ",
  },
  {
    name: "Shapes and graphics",
    zpl: "^XA^FO50,50^GC100,3,B^FS^FO200,50^GD150,100,3,B,R^FS^FO400,50^GE150,80,3,B^FS^FO50,250^GFA,8,8,1,FF00FF00FF00FF00^FS^FO100,300^GB100,100,10,B,4^FS^XZ",
  },
  {
    name: "Every barcode family",
    zpl: "^XA^BY2^FO20,20^B3N,N,60,Y,N^FDCODE39^FS^FO20,120^B8N,60,Y,N^FD1234567^FS^FO20,220^BUN,60,Y,N,Y^FD12345678901^FS^FO20,320^BEN,60,Y,N^FD123456789012^FS^FO20,420^B7N,5,3,10,,N^FDPDF417 data^FS^FO20,520^BXN,6,200^FDdatamatrix^FS^FO20,620^B2N,60,Y,N,N^FD123456^FS^FO20,720^BCN,60,Y,N,N^FD>:ABC^FS^FO300,20^BQN,2,6^FDHM,A12345^FS^XZ",
  },
  {
    name: "Label reverse and mirrored print",
    zpl: "^XA^LRY^FO50,50^GB300,100,100^FS^FO60,70^A0N,50,50^FDWHITE ON BLACK^FS^LRN^FO50,200^A0N,40,40^FDNormal^FS^XZ",
  },
  {
    name: "Two labels",
    zpl: "^XA^FO50,50^A0N,50,50^FDLabel one^FS^FO50,150^BQN,2,5^FDQA,one^FS^XZ\n^XA^FO50,50^A0N,50,50^FDLabel two^FS^FO50,150^GB200,200,5^FS^XZ",
  },
  {
    name: "Comments and odd spacing",
    zpl: "^XA\n^FX header ^FO0,0^FS this has carets in a comment\n^FO 50 , 60 ^A0N , 40 , 40 ^FD spaced ^FS\n^FO50,120\n^A0N,30,30\n^FDSplit across lines^FS\n\n\n^XZ",
  },
  {
    name: "Changed command prefix",
    zpl: "^XA^CC#\n#FO50,50#A0N,40,40#FDPrefix changed#FS#XZ",
  },
  {
    name: "Changed delimiter",
    zpl: "^XA^CD|^FO50,50^A0N,40,40^FDDelimiter changed^FS^XZ",
  },
  {
    name: "Inverted print orientation",
    zpl: "^XA^POI^FO50,50^A0N,40,40^FDUpside down^FS^FO50,150^BCN,60,Y,N,N^FD123^FS^XZ",
  },
  {
    name: "Mirrored print",
    zpl: "^XA^PMY^FO50,50^A0N,40,40^FDMirrored^FS^XZ",
  },
  {
    name: "Shifted label",
    zpl: "^XA^LS40^LT20^FO50,50^A0N,40,40^FDShifted^FS^XZ",
  },
  {
    name: "Fonts by name and escapes",
    zpl: "^XA^CI28^CWQ,E:ARIAL.TTF^FO50,50^AQN,40,40^FDCustom font^FS^FO50,120^A@N,40,40,E:ARIAL.TTF^FH^FDPrice _24 5_5E^FS^FO50,200^ACN,30,15^FDBuilt in^FS^XZ",
  },
  {
    name: "Broken: no end, stray commands, empty fields",
    zpl: "^XA^FO50,50^A0N,40,40^FDNo end^FS^FO50,120^FS^FO50,150^A0N,40,40^FD^FS^FDOrphan data^FS^FO50,300^GB^FS",
  },
];

export type { Sample };
export default samples;
