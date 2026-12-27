import Wayfold from "@/components/Wayfold";

// Runs before the first paint. The server can't know how wide the screen is, or the part of the address after #,
// so without this a computer would flash the phone's page, and a chat's address would flash the front page.
const FIRST = `(()=>{for(const m of document.querySelectorAll(".main")){const w=m.clientWidth;w>=600&&m.classList.add(w>=860?"wide":"mid")}/^#\\/./.test(location.hash)&&document.documentElement.classList.add("elsewhere")})()`;

export default function Page() {
  return (
    <>
      <Wayfold />
      <script dangerouslySetInnerHTML={{ __html: FIRST }} />
    </>
  );
}
