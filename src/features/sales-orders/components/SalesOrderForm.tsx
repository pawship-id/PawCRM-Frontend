"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Plus, Trash2 } from "lucide-react";

import {
  Alert,
  Card,
  FilterSelect,
  FormActionBar,
  Spinner,
  TextField,
  TextareaField,
} from "@/components";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { swalToast } from "@/lib/swal";
import { usePermissions } from "@/features/permissions";
import { PageHeading } from "@/features/purchasing";
import { ProductMultiPicker } from "@/features/inventory/components/ProductMultiPicker";
import { PosLinePrice } from "@/features/pos/components/PosLinePrice";
import {
  InvoiceChargeAdd,
  InvoiceChargeRow,
  InvoiceLineDiscount,
  InvoiceLineQty,
} from "@/features/sales/components/InvoiceLineInputs";
import { useInvoiceLookups } from "@/features/sales/hooks/useInvoiceLookups";
import { useCustomerSearch } from "@/features/sales/hooks/useServerSearch";
import { salesOrderService } from "@/services/salesOrder.service";
import type { Product } from "@/types/inventory";
import type { SalesOrderDetail, StockAvailability } from "@/types/salesOrder";
import { formatMoney, formatQty, isDecimal, toDecimalString, toMinor, divideRound, trimDecimal } from "@/utils/decimal";

import { failureMessage, formatDate, ORDERS_CRUMBS, ORDERS_HREF } from "../labels";
import { CashAccountSelect } from "./CashAccountSelect";

type Mode = "amount" | "percent";

interface Line {
  key: string;
  _id?: string;
  productId: string;
  name: string;
  sku: string | null;
  qty: string;
  /** The price the line started from — the catalogue's, or the order's list price. */
  unitPrice: string;
  /** Typed over it with `setPrice`; null = `unitPrice` stands. */
  priceOverride: string | null;
  discountMode: Mode;
  discountValue: string;
}

/** What the line actually sells at. */
const chargedPrice = (line: Line) => line.priceOverride ?? line.unitPrice;

interface Charge {
  key: string;
  label: string;
  amount: string;
}

const STOCK_TYPES = new Set(["standalone", "variant"]);
const HUNDRED = 100n * 10_000n;

function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function minor(value: string): bigint {
  return isDecimal(value) ? (toMinor(value) ?? 0n) : 0n;
}

/** qty × price − discount, the way the server's engine rounds it (half up). */
function lineFigures(line: Line) {
  const gross = divideRound(minor(line.qty) * minor(chargedPrice(line)), 10_000n);
  let discount =
    line.discountMode === "percent"
      ? divideRound(gross * minor(line.discountValue), HUNDRED)
      : minor(line.discountValue);
  if (discount > gross) discount = gross;
  if (discount < 0n) discount = 0n;
  return { gross, discount, net: gross - discount };
}

let keySeed = 0;
const nextKey = () => `l${(keySeed += 1)}`;

/**
 * BUAT / UBAH PESANAN — the columns of Faktur baru / Ubah faktur (Form
 * Transaksi, ui-rules §16). On an edit the header (pelanggan, cabang, gudang,
 * tanggal) and the deposits are locked (BO); lines keep the price they were
 * sold at, and the total may not drop below what was already paid.
 */
export function SalesOrderForm({ order }: { order?: SalesOrderDetail }) {
  const router = useRouter();
  const editing = Boolean(order);
  const { can } = usePermissions();
  const maySetPrice = can("customerInvoices", "setPrice");
  const lookups = useInvoiceLookups();
  const customerSearch = useCustomerSearch(lookups.customers);

  const [customerId, setCustomerId] = useState(order?.customerId ?? "");
  const [branchId, setBranchId] = useState(order?.branchId ?? "");
  const [warehouseId, setWarehouseId] = useState(order?.warehouseId ?? "");
  const [orderDate, setOrderDate] = useState(order ? order.orderDate.slice(0, 10) : today());
  const [lines, setLines] = useState<Line[]>(
    () =>
      order?.items.map((item) => ({
        key: nextKey(),
        _id: item._id,
        productId: item.productId,
        name: item.name,
        sku: item.sku,
        qty: trimDecimal(item.qty),
        // Sold off the list price: the list price is the base, the sold one the override.
        unitPrice: trimDecimal(item.listPrice ?? item.unitPrice),
        priceOverride: item.listPrice ? trimDecimal(item.unitPrice) : null,
        discountMode: "amount",
        discountValue: trimDecimal(item.discount?.resolvedAmount ?? "0"),
      })) ?? [],
  );
  const [invoiceDiscount, setInvoiceDiscount] = useState<{ mode: Mode; value: string }>({
    mode: "amount",
    value: trimDecimal(order?.invoiceDiscount?.resolvedAmount ?? "0"),
  });
  const [charges, setCharges] = useState<Charge[]>(
    () => order?.otherCharges.map((charge) => ({ key: nextKey(), ...charge, amount: trimDecimal(charge.amount) })) ?? [],
  );
  const [notes, setNotes] = useState(order?.notes ?? "");
  const [depositAmount, setDepositAmount] = useState("");
  const [depositAccount, setDepositAccount] = useState("");
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Product[]>([]);
  const [stock, setStock] = useState<Map<string, StockAvailability>>(new Map());
  const [saving, setSaving] = useState(false);

  // A single branch / warehouse is picked for the clerk.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!editing && !branchId && lookups.branches.length === 1) setBranchId(lookups.branches[0]._id);
  }, [editing, branchId, lookups.branches]);

  const warehouses = useMemo(
    () =>
      lookups.warehouses.filter(
        (warehouse) => !branchId || !warehouse.defaultBranchId || warehouse.defaultBranchId === branchId,
      ),
    [lookups.warehouses, branchId],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!editing && !warehouseId && warehouses.length === 1) setWarehouseId(warehouses[0]._id);
  }, [editing, warehouseId, warehouses]);

  const productKey = lines.map((line) => line.productId).join(",");
  // UBAH PESANAN (8 December 2026): tersedia for THIS order — fisik less the
  // older orders — not fisik − dipesan, which counted the order against
  // itself ("Tersedia 0 · kurang 3" where its page says "Tersedia 1 · kurang 2").
  const orderId = order?._id;
  useEffect(() => {
    if (!warehouseId || !productKey) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStock(new Map());
      return;
    }
    let active = true;
    salesOrderService
      .availability(warehouseId, [...new Set(productKey.split(","))], orderId)
      .then((rows) => active && setStock(new Map(rows.map((row) => [row.productId, row]))))
      .catch(() => active && setStock(new Map()));
    return () => {
      active = false;
    };
  }, [warehouseId, productKey, orderId]);

  const figures = lines.map(lineFigures);
  const subtotal = figures.reduce((sum, f) => sum + f.gross, 0n);
  const itemDiscount = figures.reduce((sum, f) => sum + f.discount, 0n);
  const afterItems = subtotal - itemDiscount;
  let orderDiscount =
    invoiceDiscount.mode === "percent"
      ? divideRound(afterItems * minor(invoiceDiscount.value), HUNDRED)
      : minor(invoiceDiscount.value);
  if (orderDiscount > afterItems) orderDiscount = afterItems;
  const chargeTotal = charges.reduce((sum, c) => sum + minor(c.amount), 0n);
  const taxRate = BigInt(Math.round((lookups.tax.taxRate || 0) * 10_000));
  const base = afterItems - orderDiscount + chargeTotal;
  const tax = !lookups.tax.priceIncludesTax && taxRate > 0n ? divideRound(base * taxRate, HUNDRED) : 0n;
  const total = base + tax;
  const paid = minor(order?.depositAmount ?? "0");
  const depositMinor = minor(depositAmount);

  const blockedReason = (() => {
    if (!editing && !customerId) return "Pilih pelanggan — pesanan wajib ada pelanggan";
    if (!editing && !branchId) return "Pilih cabang";
    if (!editing && !warehouseId) return "Pilih gudang";
    if (lines.length === 0) return "Tambahkan minimal satu barang";
    if (lines.some((line) => minor(line.qty) <= 0n)) return "Jumlah setiap barang harus lebih dari 0";
    if (editing && total < paid) return `Total tidak boleh di bawah uang muka ${formatMoney(toDecimalString(paid))}`;
    if (!editing && depositMinor > 0n && !depositAccount) return "Pilih akun uang muka masuk";
    if (!editing && depositMinor > total) return "Uang muka lebih besar dari total pesanan";
    return null;
  })();

  function patchLine(key: string, patch: Partial<Line>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addPicked() {
    const have = new Set(lines.map((line) => line.productId));
    const fresh = picked
      .filter((product) => STOCK_TYPES.has(product.productType) && !have.has(product._id))
      .map<Line>((product) => ({
        key: nextKey(),
        productId: product._id,
        name: product.name,
        sku: product.sku,
        qty: "1",
        unitPrice: trimDecimal((product as Product & { sellPrice?: string | null }).sellPrice ?? "0"),
        priceOverride: null,
        discountMode: "amount",
        discountValue: "0",
      }));
    const skipped = picked.length - fresh.length;
    setLines((current) => [...current, ...fresh]);
    setPicked([]);
    setPicking(false);
    if (skipped > 0) {
      swalToast(`${skipped} produk dilewati — sudah ada, atau bundle/induk varian yang tidak bisa dipesan.`, "error", 6000);
    }
  }

  async function submit() {
    if (blockedReason) return;
    setSaving(true);
    const payload = {
      items: lines.map((line) => ({
        ...(line._id ? { _id: line._id } : {}),
        productId: line.productId,
        qty: line.qty,
        unitPrice: chargedPrice(line),
        discount: minor(line.discountValue) > 0n ? { mode: line.discountMode, value: line.discountValue } : null,
      })),
      invoiceDiscount: minor(invoiceDiscount.value) > 0n ? invoiceDiscount : null,
      otherCharges: charges
        .filter((charge) => charge.label.trim() && minor(charge.amount) > 0n)
        .map((charge) => ({ label: charge.label.trim(), amount: charge.amount })),
      notes: notes.trim() || null,
    };
    try {
      const saved = order
        ? await salesOrderService.update(order._id, payload)
        : await salesOrderService.create({
            ...payload,
            customerId,
            branchId,
            warehouseId,
            orderDate,
            deposit: depositMinor > 0n ? { amount: depositAmount, accountId: depositAccount } : null,
          });
      swalToast(order ? "Perubahan pesanan disimpan." : `Pesanan ${saved.orderNumber} dibuat.`);
      router.push(`${ORDERS_HREF}/${saved._id}`);
    } catch (error) {
      swalToast(failureMessage(error, "Pesanan gagal disimpan"), "error", 6000);
      setSaving(false);
    }
  }

  if (lookups.loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }

  const title = order ? `Ubah pesanan ${order.orderNumber}` : "Buat pesanan";

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <PageHeading
        crumbs={[
          ...ORDERS_CRUMBS,
          ...(order ? [{ label: order.orderNumber, href: `${ORDERS_HREF}/${order._id}` }] : []),
          { label: order ? "Ubah" : "Buat pesanan" },
        ]}
        title={title}
      />

      <FormActionBar
        submitLabel={order ? "Simpan pesanan" : "Buat pesanan"}
        submitting={saving}
        disabled={Boolean(blockedReason)}
        blockedReason={blockedReason}
        cancelHref={order ? `${ORDERS_HREF}/${order._id}` : ORDERS_HREF}
      />

      {lookups.error ? <Alert variant="error">{lookups.error}</Alert> : null}

      <Card title="Rincian pesanan">
        <div className="flex flex-col gap-5">
          {order ? (
            <>
              <p className="text-sm text-muted">
                {order.source === "pos"
                  ? `Dari transaksi kasir${order.posTransactionNumber ? ` ${order.posTransactionNumber}` : ""}. `
                  : ""}
                Pelanggan, cabang, gudang, tanggal dan uang muka dikunci; yang bisa diubah: baris, diskon,
                biaya lain dan catatan.
              </p>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {[
                  ["Pelanggan", order.customerName ?? "—"],
                  ["Cabang", order.branchName ?? "—"],
                  ["Gudang", order.warehouseName ?? "—"],
                  ["Tanggal pesanan", formatDate(order.orderDate)],
                  ["Uang muka", formatMoney(order.depositAmount)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <p className="flex items-center gap-1.5 text-sm text-muted">
                      <Lock className="size-3.5" aria-hidden="true" />
                      {label}
                    </p>
                    <p className="mt-1 text-sm font-semibold tabular-nums">{value}</p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <FilterSelect
                  layout="form"
                  label="Pelanggan"
                  required
                  active={false}
                  placeholder="Pilih pelanggan"
                  value={customerId}
                  unsetValue=""
                  searchable
                  onSearchChange={customerSearch.setSearch}
                  searching={customerSearch.searching}
                  options={customerSearch.items.map((customer) => ({
                    value: customer._id,
                    label: customer.name,
                    meta: customer.phone ?? undefined,
                  }))}
                  onChange={(value) => {
                    setCustomerId(value);
                    customerSearch.remember(value);
                  }}
                />
              </div>
              <FilterSelect
                layout="form"
                label="Cabang"
                required
                active={false}
                placeholder="Pilih cabang"
                value={branchId}
                unsetValue=""
                options={lookups.branches.map((branch) => ({ value: branch._id, label: branch.name }))}
                onChange={(value) => {
                  setBranchId(value);
                  setWarehouseId("");
                }}
              />
              <FilterSelect
                layout="form"
                label="Gudang"
                required
                active={false}
                placeholder="Pilih gudang"
                value={warehouseId}
                unsetValue=""
                hint="Barang dipesan dari gudang ini dan keluar dari sini saat dijadikan faktur."
                options={warehouses.map((warehouse) => ({ value: warehouse._id, label: warehouse.name }))}
                onChange={setWarehouseId}
              />
              <TextField
                label="Tanggal pesanan"
                type="date"
                value={orderDate}
                max={today()}
                onChange={(event) => setOrderDate(event.target.value)}
                hint="Urutan antrean stok: pesanan paling lama dilayani dulu."
              />
            </div>
          )}

          <div className="overflow-x-auto border-t border-border pt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Harga</TableHead>
                  <TableHead className="w-28">Jumlah</TableHead>
                  <TableHead className="w-52">Diskon</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="w-12">
                    <span className="sr-only">Hapus</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-sm text-muted">
                      Belum ada barang. Tambah barang →
                    </TableCell>
                  </TableRow>
                ) : null}
                {lines.map((line, index) => {
                  const row = stock.get(line.productId);
                  const short = row ? minor(row.available) < minor(line.qty) : false;
                  return (
                    <TableRow key={line.key}>
                      <TableCell className="min-w-56">
                        <p className="font-medium">{line.name}</p>
                        <p className="text-xs text-muted tabular-nums">{line.sku ?? ""}</p>
                        {row ? (
                          <p className={cn("text-xs font-semibold tabular-nums", short ? "text-danger-ink" : "text-success")}>
                            {/* Faktur baru's words: "Tersedia n · kurang n". */}
                            {`Tersedia ${formatQty(minor(row.available) > 0n ? row.available : "0")}`}
                            {short
                              ? ` · kurang ${formatQty(
                                  toDecimalString(
                                    minor(line.qty) - (minor(row.available) > 0n ? minor(row.available) : 0n),
                                  ),
                                )}`
                              : ""}
                          </p>
                        ) : null}
                      </TableCell>
                      {/* THE FAKTUR ROW'S OWN CONTROLS (BO, 4 December 2026). */}
                      <TableCell className="text-right tabular-nums">
                        <PosLinePrice
                          item={{
                            name: line.name,
                            unitPrice: chargedPrice(line),
                            listPrice: line.priceOverride != null ? line.unitPrice : null,
                          }}
                          label={`Harga ${line.name}`}
                          editable={maySetPrice}
                          disabled={saving}
                          stacked
                          onChange={(typed) =>
                            patchLine(line.key, {
                              // Typing the base price back is not an override.
                              priceOverride:
                                typed !== null && Number(typed) !== Number(line.unitPrice) ? typed : null,
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <InvoiceLineQty
                          name={line.name}
                          value={line.qty}
                          disabled={saving}
                          onChange={(qty) => patchLine(line.key, { qty })}
                        />
                      </TableCell>
                      <TableCell>
                        <InvoiceLineDiscount
                          name={line.name}
                          mode={line.discountMode}
                          value={line.discountValue}
                          disabled={saving}
                          onModeChange={(discountMode) => patchLine(line.key, { discountMode })}
                          onValueChange={(discountValue) => patchLine(line.key, { discountValue })}
                        />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(toDecimalString(figures[index].net))}
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus ${line.name}`}
                          onClick={() => setLines((current) => current.filter((one) => one.key !== line.key))}
                          disabled={saving}
                        >
                          <Trash2 className="size-4 text-danger" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div>
            <Button type="button" variant="secondary" onClick={() => setPicking(true)}>
              <Plus className="size-4" />
              Tambah barang
            </Button>
          </div>

          {/*
            THE RECAP AS FAKTUR BARU DRAWS IT (BO, 4 December 2026): right-
            aligned under the rows, the order discount and each biaya lain
            typed in place, with the faktur's own controls.
          */}
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <dl className="flex w-full flex-col gap-2 self-end text-sm sm:w-96">
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular-nums">{formatMoney(toDecimalString(subtotal))}</dd>
              </div>
              {itemDiscount > 0n ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">Diskon item</dt>
                  <dd className="tabular-nums">−{formatMoney(toDecimalString(itemDiscount))}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-4">
                <dt className="text-muted">Diskon pesanan</dt>
                <dd>
                  <InvoiceLineDiscount
                    name="pesanan"
                    mode={invoiceDiscount.mode}
                    value={invoiceDiscount.value}
                    disabled={saving}
                    onModeChange={(mode) => setInvoiceDiscount((current) => ({ ...current, mode }))}
                    onValueChange={(value) => setInvoiceDiscount((current) => ({ ...current, value }))}
                  />
                </dd>
              </div>

              {charges.map((charge, index) => (
                <InvoiceChargeRow
                  key={charge.key}
                  index={index}
                  label={charge.label}
                  amount={charge.amount}
                  disabled={saving}
                  onLabelChange={(label) =>
                    setCharges((current) => current.map((one) => (one.key === charge.key ? { ...one, label } : one)))
                  }
                  onAmountChange={(amount) =>
                    setCharges((current) => current.map((one) => (one.key === charge.key ? { ...one, amount } : one)))
                  }
                  onRemove={() => setCharges((current) => current.filter((one) => one.key !== charge.key))}
                />
              ))}
              <InvoiceChargeAdd
                disabled={saving}
                onAdd={() => setCharges((current) => [...current, { key: nextKey(), label: "", amount: "" }])}
              />

              {tax > 0n ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">PPN</dt>
                  <dd className="tabular-nums">{formatMoney(toDecimalString(tax))}</dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-foreground pt-2.5 text-base font-bold">
                <dt>Total pesanan</dt>
                <dd className="tabular-nums">{formatMoney(toDecimalString(total))}</dd>
              </div>
              {order ? (
                <>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted">Uang muka diterima</dt>
                    <dd className="tabular-nums">−{formatMoney(order.depositAmount)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 font-semibold">
                    <dt>Sisa ditagih saat faktur</dt>
                    <dd className={cn("tabular-nums", total < paid && "text-danger")}>
                      {formatMoney(toDecimalString(total - paid))}
                    </dd>
                  </div>
                </>
              ) : null}
            </dl>
            <p className="self-end text-xs text-muted">Angka final dihitung ulang oleh server saat disimpan.</p>
          </div>

          <TextareaField
            label="Catatan"
            value={notes}
            placeholder="Catatan untuk tim gudang atau kasir"
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
      </Card>

      {!order ? (
        <Card title="Uang muka" description="Opsional. Dicatat sebagai uang muka (2106), bukan penjualan; dipakai otomatis saat pesanan dijadikan faktur.">
          <div className="grid gap-4 md:grid-cols-2">
            <TextField
              label="Jumlah uang muka"
              inputMode="decimal"
              value={depositAmount}
              placeholder="0"
              onChange={(event) => setDepositAmount(event.target.value.replace(/[^\d.]/g, ""))}
              error={depositMinor > total ? "Lebih besar dari total pesanan." : undefined}
            />
            <CashAccountSelect
              label="Masuk ke"
              value={depositAccount}
              onChange={setDepositAccount}
              disabled={depositMinor <= 0n}
            />
          </div>
        </Card>
      ) : null}

      {picking ? (
        <Dialog open onOpenChange={(value) => !value && setPicking(false)}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Tambah barang ke pesanan</DialogTitle>
              <DialogDescription>Hanya barang biasa atau varian yang bisa dipesan.</DialogDescription>
            </DialogHeader>
            <ProductMultiPicker
              selected={picked}
              onChange={setPicked}
              excludeIds={lines.map((line) => line.productId)}
            />
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setPicking(false)}>
                Batal
              </Button>
              <Button type="button" onClick={addPicked} disabled={picked.length === 0}>
                Tambah {picked.length || ""} barang
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </form>
  );
}
