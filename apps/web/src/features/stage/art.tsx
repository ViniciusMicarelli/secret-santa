import { useMemo, useRef, useState, type ComponentType, type Ref } from "react";
import gsap from "gsap";
import {
  Baby,
  Beer,
  Bike,
  BookOpen,
  Brush,
  Camera,
  CakeSlice,
  Candy,
  Car,
  Cat,
  ChefHat,
  Clapperboard,
  Coffee,
  Cpu,
  Dog,
  Dumbbell,
  Flower,
  Gamepad2,
  Gift,
  Glasses,
  Guitar,
  Headphones,
  Heart,
  House,
  IceCreamCone,
  Laptop,
  Luggage,
  Moon,
  Mountain,
  Music,
  Paintbrush,
  Palette,
  PawPrint,
  Pizza,
  Plane,
  Rocket,
  Search,
  Ship,
  Shirt,
  Smartphone,
  Snowflake,
  Sparkles,
  Sprout,
  Star,
  Sun,
  Tent,
  TreePalm,
  TreePine,
  Trophy,
  Tv,
  Utensils,
  Volleyball,
  Wine,
  type LucideProps,
} from "lucide-react";

// The gallery of illustrations for notes. A note stores only the key; the server keeps the same list of keys and
// refuses anything else. Pictures are the Lucide icon set (ISC, bundled locally, see THIRD_PARTY.md), drawn in one
// golden stroke so they all look alike on the night sky.
type Item = {
  key: string;
  label: string;
  words: string;
  Icon: ComponentType<LucideProps & { ref?: Ref<SVGSVGElement> }>;
};

export const gallery: Item[] = [
  { key: "cafe", label: "Café", words: "xicara manha", Icon: Coffee },
  { key: "livro", label: "Livro", words: "leitura ler", Icon: BookOpen },
  { key: "viagem", label: "Viagem", words: "mala ferias", Icon: Luggage },
  { key: "aviao", label: "Avião", words: "voo aeroporto", Icon: Plane },
  { key: "praia", label: "Praia", words: "coqueiro verao mar", Icon: TreePalm },
  { key: "montanha", label: "Montanha", words: "trilha serra", Icon: Mountain },
  { key: "musica", label: "Música", words: "nota cantar", Icon: Music },
  { key: "fone", label: "Fone de ouvido", words: "podcast", Icon: Headphones },
  { key: "violao", label: "Violão", words: "guitarra banda", Icon: Guitar },
  { key: "pet", label: "Pet", words: "pata bicho animal", Icon: PawPrint },
  { key: "gato", label: "Gato", words: "gatinho felino", Icon: Cat },
  { key: "cachorro", label: "Cachorro", words: "cao dog", Icon: Dog },
  {
    key: "esporte",
    label: "Esporte",
    words: "taca campeao time",
    Icon: Trophy,
  },
  { key: "bola", label: "Bola", words: "futebol volei jogo", Icon: Volleyball },
  { key: "bicicleta", label: "Bicicleta", words: "bike pedalar", Icon: Bike },
  {
    key: "academia",
    label: "Academia",
    words: "treino halter",
    Icon: Dumbbell,
  },
  { key: "cozinha", label: "Cozinha", words: "chef cozinhar", Icon: ChefHat },
  { key: "chocolate", label: "Chocolate", words: "doce bala", Icon: Candy },
  { key: "bolo", label: "Bolo", words: "sobremesa festa", Icon: CakeSlice },
  { key: "sorvete", label: "Sorvete", words: "gelado", Icon: IceCreamCone },
  { key: "vinho", label: "Vinho", words: "taca brinde", Icon: Wine },
  { key: "cerveja", label: "Cerveja", words: "chopp bar", Icon: Beer },
  { key: "pizza", label: "Pizza", words: "comida", Icon: Pizza },
  {
    key: "restaurante",
    label: "Restaurante",
    words: "jantar talher",
    Icon: Utensils,
  },
  { key: "games", label: "Games", words: "videogame controle", Icon: Gamepad2 },
  { key: "cinema", label: "Cinema", words: "filme", Icon: Clapperboard },
  { key: "serie", label: "Série", words: "tv televisao", Icon: Tv },
  { key: "camera", label: "Câmera", words: "foto fotografia", Icon: Camera },
  { key: "arte", label: "Arte", words: "pintura paleta", Icon: Palette },
  { key: "pincel", label: "Pincel", words: "desenho pintar", Icon: Paintbrush },
  { key: "planta", label: "Planta", words: "folha jardim", Icon: Sprout },
  { key: "flor", label: "Flor", words: "jardim", Icon: Flower },
  { key: "arvore", label: "Árvore", words: "pinheiro natal", Icon: TreePine },
  { key: "moda", label: "Moda", words: "roupa camisa estilo", Icon: Shirt },
  { key: "oculos", label: "Óculos", words: "grau", Icon: Glasses },
  { key: "maquiagem", label: "Maquiagem", words: "beleza pincel", Icon: Brush },
  {
    key: "tecnologia",
    label: "Tecnologia",
    words: "chip programacao",
    Icon: Cpu,
  },
  {
    key: "computador",
    label: "Computador",
    words: "notebook trabalho",
    Icon: Laptop,
  },
  { key: "celular", label: "Celular", words: "telefone", Icon: Smartphone },
  { key: "carro", label: "Carro", words: "dirigir", Icon: Car },
  { key: "casa", label: "Casa", words: "lar", Icon: House },
  { key: "bebe", label: "Bebê", words: "filho crianca", Icon: Baby },
  { key: "coracao", label: "Coração", words: "amor", Icon: Heart },
  { key: "estrela", label: "Estrela", words: "brilho", Icon: Star },
  { key: "presente", label: "Presente", words: "natal surpresa", Icon: Gift },
  { key: "neve", label: "Neve", words: "inverno frio", Icon: Snowflake },
  { key: "camping", label: "Camping", words: "barraca acampar", Icon: Tent },
  { key: "barco", label: "Barco", words: "navio mar", Icon: Ship },
  { key: "sol", label: "Sol", words: "dia verao", Icon: Sun },
  { key: "lua", label: "Lua", words: "noite", Icon: Moon },
  { key: "foguete", label: "Foguete", words: "espaco", Icon: Rocket },
];

const byKey = new Map(gallery.map((item) => [item.key, item]));
const plain = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function artLabel(key: string) {
  return byKey.get(key)?.label ?? "Sem ilustração";
}

// One picture. Without a key (or with an unknown one) a spark is drawn, so a note never looks broken.
export function Art({
  name,
  size = 64,
  svg,
}: {
  name: string;
  size?: number;
  svg?: Ref<SVGSVGElement>;
}) {
  const Icon = byKey.get(name)?.Icon ?? Sparkles;
  return (
    <Icon
      ref={svg}
      className="st-art"
      size={size}
      strokeWidth={1.5}
      aria-hidden="true"
    />
  );
}

// Draws the picture as if with a pen, then lets it glow. The returned timeline is for the caller to clean up.
export function drawArt(svg: SVGSVGElement, delay = 0, speed = 1) {
  const shapes = Array.from(svg.querySelectorAll<SVGElement>("*")).filter(
    (el) => !(el instanceof SVGSVGElement),
  );
  shapes.forEach((el) => el.setAttribute("pathLength", "1"));
  const tl = gsap.timeline({ delay });
  tl.timeScale(speed);
  tl.set(svg, { autoAlpha: 1 })
    .fromTo(
      shapes,
      { strokeDasharray: 1, strokeDashoffset: 1 },
      {
        strokeDashoffset: 0,
        duration: 1.1,
        ease: "power2.inOut",
        stagger: 0.07,
      },
    )
    .fromTo(
      svg,
      { scale: 0.94, filter: "drop-shadow(0 0 2px #f3d38a44)" },
      {
        scale: 1,
        filter: "drop-shadow(0 0 8px #f3d38a88)",
        duration: 0.7,
        ease: "back.out(2)",
      },
      "-=0.45",
    )
    .set(shapes, { clearProps: "strokeDasharray,strokeDashoffset" });
  return tl;
}

export function ArtPicker({
  value,
  onChange,
  label = "Ilustração",
}: {
  value: string;
  onChange: (key: string) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => {
    const q = plain(query.trim());
    return q
      ? gallery.filter((item) =>
          plain(`${item.label} ${item.words}`).includes(q),
        )
      : gallery;
  }, [query]);
  return (
    <div className="st-picker">
      <button
        type="button"
        className="st-picker-toggle"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setTimeout(() => search.current?.focus(), 0);
        }}
      >
        <Art name={value} size={26} />
        <span>{value ? artLabel(value) : label}</span>
      </button>
      {open && (
        <div className="st-picker-box">
          <label className="st-picker-search">
            <Search size={16} aria-hidden="true" />
            <input
              ref={search}
              type="search"
              aria-label="Buscar ilustração"
              placeholder="Buscar: café, viagem, pet..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="st-grid" role="group" aria-label="Ilustrações">
            {shown.map((item) => (
              <button
                type="button"
                key={item.key}
                title={item.label}
                aria-label={item.label}
                aria-pressed={value === item.key}
                className={value === item.key ? "on" : ""}
                onClick={() => {
                  onChange(value === item.key ? "" : item.key);
                  setOpen(false);
                }}
              >
                <Art name={item.key} size={30} />
                <small>{item.label}</small>
              </button>
            ))}
            {shown.length === 0 && (
              <p className="st-grid-empty">Nada com esse nome.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
