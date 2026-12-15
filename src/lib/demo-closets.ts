export type ClosetGear = {
  id: string;
  name: string;
  owner: string;
  weight: number;
  image: string;
};
export const closetGear: ClosetGear[] = [
  {
    id: "tent",
    name: "Two-person tent",
    owner: "Alex",
    weight: 1800,
    image: "/categories/tent.webp",
  },
  {
    id: "headlamp",
    name: "Headlamp",
    owner: "Alex",
    weight: 85,
    image: "/categories/headlamp.jfif",
  },
  {
    id: "mug",
    name: "Camp mug",
    owner: "Alex",
    weight: 100,
    image: "/categories/mug.webp",
  },
  {
    id: "stove",
    name: "Camp stove",
    owner: "Sam",
    weight: 350,
    image: "/categories/stove.webp",
  },
  {
    id: "filter",
    name: "Water filter",
    owner: "Sam",
    weight: 65,
    image: "/categories/filter.jfif",
  },
  {
    id: "pack",
    name: "Trail backpack",
    owner: "Sam",
    weight: 1200,
    image: "/categories/bagpack.png",
  },
];
