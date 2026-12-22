import { paise, type Invoice } from "./gst";
const nums = ["taxable", "cgst", "sgst", "igst", "round", "total"] as const;
function cell(v: string, numeric = false) {
  return (
    '"' +
    (/^[\s]*[+=@-]/.test(v) && !numeric ? "'" : "") +
    v.replaceAll('"', '""') +
    '"'
  );
}
export function csv(list: Invoice[], register: boolean) {
  const rows = [
    [
      "Supplier",
      "Supplier GSTIN",
      "Buyer GSTIN",
      "Invoice number",
      "Date",
      "Place of supply",
      "Taxable",
      "CGST",
      "SGST",
      "IGST",
      "Round off",
      "Total",
    ],
    ...list.map((f) => [
      f.supplier,
      f.gstin,
      f.buyer,
      f.number,
      f.date,
      f.pos,
      ...nums.map((k) => f[k].toFixed(2)),
    ]),
  ];
  if (register)
    rows.push([
      "Total",
      "",
      "",
      "",
      "",
      "",
      ...nums.map((k) =>
        (list.reduce((a, b) => a + paise(b[k]), 0) / 100).toFixed(2),
      ),
    ]);
  return (
    "\ufeff" +
    rows.map((r) => r.map((v, i) => cell(v, i >= 6)).join(",")).join("\r\n")
  );
}
const escapeXML = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
function ledger(name: string, n: number, party = false) {
  if (!n) return "";
  return `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${escapeXML(name)}</LEDGERNAME><ISDEEMEDPOSITIVE>${n < 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><ISPARTYLEDGER>${party ? "Yes" : "No"}</ISPARTYLEDGER><AMOUNT>${n.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
}
export function tally(list: Invoice[]) {
  return `<?xml version="1.0" encoding="UTF-8"?><ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Import</TALLYREQUEST><TYPE>Data</TYPE><ID>Vouchers</ID></HEADER><BODY><DESC/><DATA>${list.map((f) => `<TALLYMESSAGE><VOUCHER VCHTYPE="Purchase" ACTION="Create"><DATE>${f.date.replaceAll("-", "")}</DATE><VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME><REFERENCE>${escapeXML(f.number)}</REFERENCE><PARTYLEDGERNAME>${escapeXML(f.supplier)}</PARTYLEDGERNAME><PARTYGSTIN>${f.gstin}</PARTYGSTIN><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>${ledger(f.supplier, f.total, true) + ledger("Purchase", -f.taxable) + ledger("Input CGST", -f.cgst) + ledger("Input SGST", -f.sgst) + ledger("Input IGST", -f.igst) + ledger("Round Off", -f.round)}</VOUCHER></TALLYMESSAGE>`).join("")}</DATA></BODY></ENVELOPE>`;
}
