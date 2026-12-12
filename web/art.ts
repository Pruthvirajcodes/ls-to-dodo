// Each row is one pixel high. The SVG stays crisp at any pixel density.
const bird = [
  "           #######",
  "         ##wwwwwww##",
  "        #wwwwwwwwwww#",
  "       #wwwwwwwwwwwww#",
  "      #wwwww##wwwwwwww#",
  "    ###wwwww##wwwwwwww#",
  "  ##yyyo#wwwwwwwsswwww#",
  " #yyyyyyo##wwwwwwwwwww#",
  "#yyyyyyyyoo#wwwwwwwwss#",
  "#yyoo#######wwwwwwwsss#",
  "#yo##     #wwwwwwwwwss#",
  " #o#      #wwwwwwwwwww##",
  "  #       #wwwwwwwwwwwww##      ##",
  "         #wwwwwwwwwwwwwwww##  ##ww#",
  "        #wwwwwww########wwww##www#",
  "       #wwwwwww#gggggggg###wwwww##",
  "       #wwwwww#gggggggggggg##wwwww#",
  "      #wwwwwww#gggggggggggggg#w###",
  "      #wwwwwww#gggggggggggddd##s#",
  "      #wwwwwwww#ggggggggddddd#ss#",
  "      #wwwwwwwww##dddddddd###sss#",
  "       #wwwwwwwwss########sssss#",
  "       #swwwwwwwwwwwssssssssss#",
  "        ##sswwwwwwwwwwssssss##",
  "          ###ssssssssssss###",
  "             ############",
  "              #o#   #o#",
  "              #y#   #y#",
  "            ##yy# ##yy#",
  "           #yyyy##yyyy#",
  "           ###########",
];
const lemon = [
  "            ###",
  "          ##ggg#",
  "         #ggggg#",
  "         #ggdd#",
  "         #####",
  "       ##yyyyy##",
  "     ##yyyyyyyyy#",
  "    #yywwwyyyyyy#",
  "   #yywyyyyyyyyy#",
  "  #yywyyyyyyyyyo#",
  "  #yyyyyyyyyyyy#",
  "  #yyyyyyyyyyyo#",
  " #yyyyyyyyyyoo#",
  " #yyyyyyyyooo#",
  "  ##yyyyooo##",
  "    #######",
];
const palette: Record<string, string> = {
  "#": "#191d17",
  g: "#ceff53",
  d: "#a4d33e",
  y: "#ffda36",
  o: "#ff9a35",
  w: "#fffef9",
  s: "#dcded6",
};
function sprite(rows: string[], x: number, y: number) {
  return rows
    .map((row, j) =>
      row
        .split("")
        .map((p, i) =>
          p === " "
            ? ""
            : '<rect x="' +
              (x + i) +
              '" y="' +
              (y + j) +
              '" width="1" height="1" fill="' +
              palette[p] +
              '"/>',
        )
        .join(""),
    )
    .join("");
}
export const art =
  '<svg viewBox="0 0 88 37" shape-rendering="crispEdges"><path fill="#dfe3db" d="M4 30h14v1H4zM50 33h33v1H50z"/>' +
  sprite(lemon, 2, 9) +
  sprite(bird, 47, 2) +
  '<path fill="#262826" d="M23 20h3v1h-3zm5 0h3v1h-3zm5 0h3v1h-3zm5 0h3v1h-3zm-1-3h2v1h1v1h1v1h1v1h-1v1h-1v1h-1v1h-2v-1h1v-1h1v-3h-1v-1h-1z"/><path fill="#96be33" d="M39 6h1v2h2v1h-2v2h-1V9h-2V8h2zM77 5h1v1h1v1h-1v1h-1V7h-1V6h1z"/></svg>';
