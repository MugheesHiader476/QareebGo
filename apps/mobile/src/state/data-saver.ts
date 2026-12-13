/**
 * "Save data" (doc 18 §2.4, D-107): prepaid data is the buyer's biggest cost. When on, product lists load the
 * 200 px photo, a product shows one photo until "Show all photos" is tapped, and the order map waits until the
 * parcel is on its way (or the buyer taps "Show map"). Kept on the phone; off by default.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

type DataSaverState = { on: boolean; setOn: (on: boolean) => void };

export const useDataSaver = create<DataSaverState>()(
	persist((set) => ({ on: false, setOn: (on) => set({ on }) }), {
		name: 'qg.data-saver',
		version: 1,
		storage: createJSONStorage(() => AsyncStorage),
		partialize: (s) => ({ on: s.on }),
	}),
);

/** The photo a product card should load. */
export const cardPhoto = (
	p: { thumbUrl: string | null; thumbSmallUrl?: string | null },
	saveData: boolean,
) => (saveData ? (p.thumbSmallUrl ?? p.thumbUrl) : p.thumbUrl);
