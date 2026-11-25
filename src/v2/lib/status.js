/*
 * One status model for the whole dashboard (SPEC §4.2): the same colour and
 * icon as the driver app for the same state, with labels worded for
 * dispatchers. Every chip pairs the colour with an icon and words.
 */
import {
  Clock, BellRing, UserCheck, PackageCheck, Truck, MapPinCheck, BadgeCheck,
  PackageX, Undo2, CircleSlash, Warehouse,
} from 'lucide-react';

export const ORDER_STATUS = {
  // pending and confirmed are one label: new orders are pending, an unassigned
  // order goes back to confirmed, and a timed-out order goes back to pending.
  pending:          { key: 'to_assign',  label: 'To assign',          tone: 'hub',       Icon: Clock },
  confirmed:        { key: 'to_assign',  label: 'To assign',          tone: 'hub',       Icon: Clock },
  assigned:         { key: 'waiting',    label: 'Waiting for driver', tone: 'new',       Icon: BellRing },
  accepted:         { key: 'accepted',   label: 'Accepted',           tone: 'todo',      Icon: UserCheck },
  pickup_assigned:  { key: 'pickup_assigned', label: 'Assigned pickup', tone: 'todo',   Icon: UserCheck },
  picked_up:        { key: 'picked_up',  label: 'Picked up',          tone: 'picked',    Icon: PackageCheck },
  delivery_assigned: { key: 'delivery_assigned', label: 'Assigned delivery', tone: 'picked', Icon: UserCheck },
  in_transit:       { key: 'on_the_way', label: 'On the way',         tone: 'transit',   Icon: Truck },
  out_for_delivery: { key: 'on_the_way', label: 'On the way',         tone: 'transit',   Icon: Truck },
  arrived:          { key: 'arrived',    label: 'Arrived',            tone: 'arrived',   Icon: MapPinCheck },
  delivered:        { key: 'delivered',  label: 'Delivered',          tone: 'done',      Icon: BadgeCheck },
  failed:           { key: 'not_delivered', label: 'Not delivered',   tone: 'failed',    Icon: PackageX },
  returned:         { key: 'returned',   label: 'Returned',           tone: 'returned',  Icon: Undo2 },
  cancelled:        { key: 'cancelled',  label: 'Cancelled',          tone: 'cancelled', Icon: CircleSlash },
  warehouse_in:     { key: 'at_hub',     label: 'At hub',             tone: 'hub',       Icon: Warehouse },
};

/** The Home "Today" funnel groups (HOME-2): assigned and accepted read as one "Assigned" step. */
export const FUNNEL_STAGE = {
  to_assign:     { label: 'To assign',     tone: 'hub',     Icon: Clock },
  assigned:      { label: 'Assigned',      tone: 'todo',    Icon: UserCheck },
  on_the_way:    { label: 'On the way',    tone: 'transit', Icon: Truck },
  delivered:     { label: 'Delivered',     tone: 'done',    Icon: BadgeCheck },
  not_delivered: { label: 'Not delivered', tone: 'failed',  Icon: PackageX },
};

export function orderStatus(status) {
  return ORDER_STATUS[status] || { key: status, label: status || '—', tone: 'cancelled', Icon: CircleSlash };
}
