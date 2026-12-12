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
// Merge each run of one colour into a single rect to keep the DOM small.
function sprite(rows: string[], scale: number) {
  const width = Math.max(...rows.map((row) => row.length));
  let rects = "";
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      let end = x + 1;
      while (end < row.length && row[end] === row[x]) end++;
      if (row[x] !== " ")
        rects +=
          '<rect x="' +
          x +
          '" y="' +
          y +
          '" width="' +
          (end - x) +
          '" height="1" fill="' +
          palette[row[x]] +
          '"/>';
      x = end;
    }
  });
  return (
    '<svg viewBox="0 0 ' +
    width +
    " " +
    rows.length +
    '" width="' +
    width * scale +
    '" height="' +
    rows.length * scale +
    '" shape-rendering="crispEdges">' +
    rects +
    "</svg>"
  );
}
export const lemonArt = sprite(lemon, 3);
export const birdArt = sprite(bird, 3);
