export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
export const blank = {
  name: "",
  address: "",
  user: "",
  port: "",
  group: "",
  tags: "",
  auth: "auto",
  key: "",
  jump: "",
  forward: "",
  favorite: false,
  reconnect: false,
  icon: 0,
  color: 0,
  last: 0,
  id: "",
};
export type Host = typeof blank & { monitor?: boolean };
