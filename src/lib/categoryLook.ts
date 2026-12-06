import {
  Utensils, Wine, Coffee, ShoppingBasket, Car, Fuel, Plane, TrainFront, BedDouble, House,
  Zap, ShoppingBag, Ticket, HeartPulse, Gift, Receipt,
  type LucideIcon,
} from 'lucide-react';
import type { ExpenseCategory } from '../types';

// How each label looks, in the expense list and in the label picker.
// Apple system colours on a soft wash of themselves: readable in both themes.
export const CATEGORY_LOOK: Record<ExpenseCategory, { icon: LucideIcon; tint: string; name: string }> = {
  food:      { icon: Utensils,       name: 'Food',        tint: 'text-[#FF9F0A] bg-[#FF9F0A]/15' },
  drinks:    { icon: Wine,           name: 'Drinks',      tint: 'text-[#BF5AF2] bg-[#BF5AF2]/15' },
  coffee:    { icon: Coffee,         name: 'Coffee/Chai', tint: 'text-[#AC8E68] bg-[#AC8E68]/15' },
  groceries: { icon: ShoppingBasket, name: 'Groceries',   tint: 'text-[#34C759] bg-[#34C759]/15' },
  transport: { icon: Car,            name: 'Transport',   tint: 'text-[#0A84FF] bg-[#0A84FF]/15' },
  fuel:      { icon: Fuel,           name: 'Fuel',        tint: 'text-[#FF6961] bg-[#FF6961]/15' },
  flight:    { icon: Plane,          name: 'Flight',      tint: 'text-[#5AC8FA] bg-[#5AC8FA]/15' },
  train:     { icon: TrainFront,     name: 'Train',       tint: 'text-[#5E5CE6] bg-[#5E5CE6]/15' },
  stay:      { icon: BedDouble,      name: 'Stay',        tint: 'text-[#30B0C7] bg-[#30B0C7]/15' },
  rent:      { icon: House,          name: 'Rent',        tint: 'text-[#30B0C7] bg-[#30B0C7]/15' },
  bills:     { icon: Zap,            name: 'Bills',       tint: 'text-[#FFCC00] bg-[#FFCC00]/15' },
  shopping:  { icon: ShoppingBag,    name: 'Shopping',    tint: 'text-[#FF375F] bg-[#FF375F]/15' },
  fun:       { icon: Ticket,         name: 'Fun',         tint: 'text-[#FF2D55] bg-[#FF2D55]/15' },
  health:    { icon: HeartPulse,     name: 'Health',      tint: 'text-[#FF453A] bg-[#FF453A]/15' },
  gift:      { icon: Gift,           name: 'Gift',        tint: 'text-[#FF375F] bg-[#FF375F]/15' },
  other:     { icon: Receipt,        name: 'Other',       tint: 'text-gray-500 bg-gray-100' },
};
