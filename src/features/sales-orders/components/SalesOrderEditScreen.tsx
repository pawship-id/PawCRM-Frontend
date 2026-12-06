"use client";

import Link from "next/link";

import { Alert, Spinner } from "@/components";

import { useSalesOrder } from "../hooks/useSalesOrder";
import { ORDERS_HREF } from "../labels";
import { SalesOrderForm } from "./SalesOrderForm";

/** Ubah pesanan — only while the order is Dibuat. */
export function SalesOrderEditScreen({ orderId }: { orderId: string }) {
  const { order, loading, error, notFound } = useSalesOrder(orderId);

  if (loading && !order) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (notFound) return <Alert variant="error">Pesanan tidak ditemukan.</Alert>;
  if (error || !order) return <Alert variant="error">{error ?? "Gagal memuat pesanan"}</Alert>;
  if (order.status !== "open") {
    return (
      <Alert variant="warning">
        {order.orderNumber} sudah {order.statusLabel} dan tidak bisa diubah.{" "}
        <Link href={`${ORDERS_HREF}/${order._id}`} className="underline">
          Lihat pesanan
        </Link>
      </Alert>
    );
  }
  return <SalesOrderForm order={order} />;
}
