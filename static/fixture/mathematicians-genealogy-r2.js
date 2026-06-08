// ---- DATA --------------------------------------------------------------
// era: 0 pre-genealogy/antiquity · 1 17th c · 2 18th c · 3 19th c · 4 early–mid 20th c · 5 late 20th c–present
const ERAS = [
  {k:0,name:"Antiquity & pre-genealogy",c:"var(--e0)"},
  {k:1,name:"17th century",c:"var(--e1)"},
  {k:2,name:"18th century",c:"var(--e2)"},
  {k:3,name:"19th century",c:"var(--e3)"},
  {k:4,name:"Early–mid 20th c.",c:"var(--e4)"},
  {k:5,name:"Late 20th c.–present",c:"var(--e5)"},
];
const ERAC = {0:"#8c8273",1:"#2f6b6b",2:"#b8862f",3:"#b5562f",4:"#37507e",5:"#7d2240"};

// Field categories (coarse buckets derived heuristically from each node's `field` string)
// ── Canonical field taxonomy: Mathematics Subject Classification (MSC2020) ──
// Source: MSC2020, jointly maintained by Mathematical Reviews (AMS) & zbMATH —
// https://zbmath.org/static/msc2020.pdf  (CC-BY-NC-SA). 63 two-digit top-level classes.
// The per-node `msc` code is a HEURISTIC primary classification DERIVED from each
// figure's free-text field label — not an authoritative MathSciNet assignment.
const MSC = {
  "00":"General","01":"History & biography","03":"Mathematical logic & foundations",
  "05":"Combinatorics","06":"Order, lattices, ordered algebraic structures",
  "08":"General algebraic systems","11":"Number theory","12":"Field theory & polynomials",
  "13":"Commutative algebra","14":"Algebraic geometry","15":"Linear & multilinear algebra",
  "16":"Associative rings & algebras","17":"Nonassociative rings & algebras",
  "18":"Category theory; homological algebra","19":"K-theory","20":"Group theory & generalizations",
  "22":"Topological & Lie groups","26":"Real functions","28":"Measure & integration",
  "30":"Functions of a complex variable","31":"Potential theory","32":"Several complex variables",
  "33":"Special functions","34":"Ordinary differential equations","35":"Partial differential equations",
  "37":"Dynamical systems & ergodic theory","39":"Difference & functional equations",
  "40":"Sequences, series, summability","41":"Approximations & expansions",
  "42":"Harmonic analysis on Euclidean spaces","43":"Abstract harmonic analysis",
  "44":"Integral transforms, operational calculus","45":"Integral equations","46":"Functional analysis",
  "47":"Operator theory","49":"Calculus of variations & optimal control","51":"Geometry",
  "52":"Convex & discrete geometry","53":"Differential geometry","54":"General topology",
  "55":"Algebraic topology","57":"Manifolds & cell complexes","58":"Global analysis on manifolds",
  "60":"Probability theory & stochastic processes","62":"Statistics","65":"Numerical analysis",
  "68":"Computer science","70":"Mechanics of particles & systems","74":"Mechanics of deformable solids",
  "76":"Fluid mechanics","78":"Optics, electromagnetic theory","80":"Thermodynamics, heat transfer",
  "81":"Quantum theory","82":"Statistical mechanics","83":"Relativity & gravitational theory",
  "85":"Astronomy & astrophysics","86":"Geophysics","90":"Operations research & math programming",
  "91":"Game theory, economics, social & behavioral sciences","92":"Biology & other natural sciences",
  "93":"Systems theory; control","94":"Information & communication, circuits","97":"Mathematics education"
};
// 63 canonical codes folded into 12 legible colour groups; the precise code is kept per node.
const MSCG = {};
[["found",["00","01","03","97"]],["comb",["05"]],["nt",["11"]],
 ["alg",["06","08","12","13","15","16","17","18","19","20","22"]],["ag",["14"]],
 ["ana",["26","28","30","31","32","33","34","35","39","40","41","42","43","44","45","46","47","49"]],
 ["geo",["51","52","53"]],["top",["54","55","57","58"]],["dyn",["37"]],
 ["prob",["60","62"]],["numcs",["65","68","94"]],
 ["phys",["70","74","76","78","80","81","82","83","85","86","90","91","92","93"]]
].forEach(([g,cs])=>cs.forEach(c=>{MSCG[c]=g;}));
const FIELDS = [
  {k:"found",name:"Foundations, logic & general", c:"#5b4b9a"},
  {k:"comb", name:"Combinatorics (05)",           c:"#7a9a3a"},
  {k:"nt",   name:"Number theory (11)",           c:"#a4243b"},
  {k:"alg",  name:"Algebra (06–22)",              c:"#c4641f"},
  {k:"ag",   name:"Algebraic geometry (14)",      c:"#8a6d2f"},
  {k:"ana",  name:"Analysis (26–49)",             c:"#2f7b74"},
  {k:"geo",  name:"Geometry (51–53)",             c:"#b8902f"},
  {k:"top",  name:"Topology (54–58)",             c:"#5f7d3a"},
  {k:"dyn",  name:"Dynamical systems (37)",       c:"#93577f"},
  {k:"prob", name:"Probability & statistics (60,62)", c:"#3f6fa3"},
  {k:"numcs",name:"Numerical & computer sci. (65,68,94)", c:"#6a8caf"},
  {k:"phys", name:"Mechanics, physics & applied (70–93)", c:"#a04668"},
];
const FIELDC = Object.fromEntries(FIELDS.map(f=>[f.k,f.c]));
// Heuristic primary MSC code from a free-text field label (specific → general).
function mscCode(s){
  s=(s||"").toLowerCase();
  if(/educat/.test(s)) return "97";
  if(/info(rmation)?\b|coding theory|communication/.test(s)) return "94";
  if(/complexity|computer science|algorithm|cybernetic|\bai\b/.test(s)) return "68";
  if(/proof theory|model theory|recursion|computab|set theory|set-theoretic|logic|foundation|intuitionism|type theory/.test(s)) return "03";
  if(/combinator/.test(s)) return "05";
  if(/arithmetic geometry|algebraic geometry|hodge|\bscheme/.test(s)) return "14";
  if(/geometry of numbers/.test(s)) return "11";
  if(/number theory|arithmetic|transcend|zeta|modular form|automorphic|diophantine|p-adic|langlands|class field|elliptic curve|iwasawa|sphere packing|\bbsd\b|quadratic form|trace formula|matrix theory/.test(s)) return "11";
  if(/category|homological/.test(s)) return "18";
  if(/k-theory/.test(s)) return "19";
  if(/lie alg/.test(s)) return "17";
  if(/lie (group|theory)|\blie\b|topological group/.test(s)) return "22";
  if(/nonassociative/.test(s)) return "17";
  if(/commutative algebra|nakayama|gr(ö|o)bner/.test(s)) return "13";
  if(/field theory|polynomial|galois/.test(s)) return "12";
  if(/linear algebra|exterior algebra/.test(s)) return "15";
  if(/order, lattice|lattices|boolean/.test(s)) return "06";
  if(/group|represent|invariant|cluster algebra|vertex algebra/.test(s)) return "20";
  if(/ring|jacobson|witt vector/.test(s)) return "16";
  if(/quaternion|tsen|golod|abstract algebra|algebra\b/.test(s)) return "16";
  if(/dynam|ergodic|chaos|fractal/.test(s)) return "37";
  if(/several complex|stein manifold|analytic space/.test(s)) return "32";
  if(/complex (analysis|variable|geometry|dynam)|value distribution|bergman|teichm|kleinian|riemann surface|conformal|quasiconformal|julia/.test(s)) return "30";
  if(/potential theory/.test(s)) return "31";
  if(/special function/.test(s)) return "33";
  if(/abstract harmonic/.test(s)) return "43";
  if(/harmonic|fourier|wavelet|trigonometric series/.test(s)) return "42";
  if(/operator/.test(s)) return "47";
  if(/functional analysis|fixed-point|distribution|banach space|hilbert space/.test(s)) return "46";
  if(/integral equation/.test(s)) return "45";
  if(/integral transform|laplace transform|operational calculus/.test(s)) return "44";
  if(/approxim|pad(é|e) approx/.test(s)) return "41";
  if(/summability|\bseries\b|sequence|continued fraction/.test(s)) return "40";
  if(/calculus of variations|optimal transport|geometric measure|convex analysis/.test(s)) return "49";
  if(/measure|integration|caccioppoli/.test(s)) return "28";
  if(/stochastic pde/.test(s)) return "60";
  if(/\bpde\b|partial differential|microlocal|d-module/.test(s)) return "35";
  if(/ordinary differential/.test(s)) return "34";
  if(/difference equation|functional equation/.test(s)) return "39";
  if(/real (analysis|function)|vitali/.test(s)) return "26";
  if(/index theory|gauge|global analysis|analysis on manifold/.test(s)) return "58";
  if(/algebraic topology|cobordism|homotopy|intersection homology/.test(s)) return "55";
  if(/knot|low-dimensional|surgery|4-manifold|3-manifold|cell complex|\bmanifold/.test(s)) return "57";
  if(/topolog/.test(s)) return "54";
  if(/symplectic|contact geom|differential geometry|tensor|finsler/.test(s)) return "53";
  if(/convex|discrete geometry/.test(s)) return "52";
  if(/projective|non-euclidean|erlangen|crystallog|geometr/.test(s)) return "51";
  if(/statistical mechanics/.test(s)) return "82";
  if(/statistic/.test(s)) return "62";
  if(/probab|martingale|stochastic|large deviation|\bsle\b|it(ô|o) calculus|finance/.test(s)) return "60";
  if(/numerical/.test(s)) return "65";
  if(/fluid/.test(s)) return "76";
  if(/relativity|gravitation/.test(s)) return "83";
  if(/quantum|\bqft\b/.test(s)) return "81";
  if(/optics|electromagnetic/.test(s)) return "78";
  if(/thermodynam|heat transfer/.test(s)) return "80";
  if(/astronom|astrophys|celestial/.test(s)) return "85";
  if(/geophys/.test(s)) return "86";
  if(/elasticity|deformable solid/.test(s)) return "74";
  if(/mechanic|physics/.test(s)) return "81";
  if(/operations research|linear programming|mathematical programming|dynamic programming/.test(s)) return "90";
  if(/game theory|econom|social/.test(s)) return "91";
  if(/control|systems theory/.test(s)) return "93";
  if(/optim/.test(s)) return "90";
  if(/biolog|genetic/.test(s)) return "92";
  if(/\bnt\b|analytic number/.test(s)) return "11";
  if(/stability/.test(s)) return "34";
  if(/singularit/.test(s)) return "58";
  if(/applied/.test(s)) return "35";
  if(/differential equation/.test(s)) return "34";
  if(/analy|calculus/.test(s)) return "26";
  return "00";
}
function fieldCat(s){ return MSCG[mscCode(s)] || "found"; }
let colorMode="era";
// Country = conventional nationality / origin. Émigrés are shown by origin; shifting
// borders (Prussia, Austria-Hungary, Russian Empire/USSR) make some calls approximate.
const COUNTRIES = [
  {k:"fr",name:"France",c:"#3f6fa3"},
  {k:"de",name:"Germany",c:"#a9762f"},
  {k:"uk",name:"United Kingdom",c:"#6b2f3a"},
  {k:"ru",name:"Russia / USSR",c:"#9a3324"},
  {k:"us",name:"United States",c:"#2f7b74"},
  {k:"hu",name:"Hungary",c:"#c4641f"},
  {k:"pl",name:"Poland",c:"#5b4b9a"},
  {k:"at",name:"Austria",c:"#6f6f2a"},
  {k:"ch",name:"Switzerland",c:"#a04668"},
  {k:"sc",name:"Scandinavia",c:"#2f7d5f"},
  {k:"jp",name:"Japan",c:"#9a5fb0"},
  {k:"gr",name:"Greece",c:"#8c8273"},
  {k:"it",name:"Italy",c:"#4f9a52"},
  {k:"ot",name:"Other",c:"#b0a48f"},
];
const CCOLOR = Object.fromEntries(COUNTRIES.map(c=>[c.k,c.c]));
const CC = {
euclid:"gr",archimedes:"gr",fermat:"fr",descartes:"fr",abel:"sc",galois:"fr",jacobi:"de",cayley:"uk",barrow:"uk",newton:"uk",cotes:"uk",leibniz:"de",jbernoulli:"ch",johbernoulli:"ch",dbernoulli:"ch",euler:"ch",kastner:"de",lagrange:"ot",laplace:"fr",pfaff:"de",fourier:"fr",gauss:"de",poisson:"fr",bessel:"de",cauchy:"fr",mobius:"de",gudermann:"de",gerling:"de",lobachevsky:"ru",plucker:"de",dirichlet:"de",liouville:"fr",kummer:"de",weierstrass:"de",chebyshev:"ru",hermite:"fr",eisenstein:"de",kronecker:"de",riemann:"de",dedekind:"de",lipschitz:"de",darboux:"fr",schwarz:"de",mittagleffler:"sc",killing:"de",cantor:"de",gordan:"de",frobenius:"de",klein:"de",kovalevskaya:"ru",story:"us",lindemann:"de",poincare:"fr",markov:"ru",picard:"fr",lyapunov:"ru",hurwitz:"de",hensel:"de",emoore:"us",hilbert:"de",minkowski:"de",hadamard:"fr",bocher:"us",sommerfeld:"de",ecartan:"fr",egorov:"ru",borel:"fr",eschmidt:"de",montel:"fr",hardy:"uk",frechet:"fr",veblen:"us",fejer:"hu",enoether:"de",luzin:"ru",lefschetz:"us",weyl:"de",littlewood:"uk",levy:"fr",bieberbach:"de",ramanujan:"ot",hecke:"de",steinhaus:"pl",courant:"de",paleksandrov:"ru",titchmarsh:"uk",zygmund:"pl",schur:"de",friedrichs:"de",brauer:"de",kolmogorov:"ru",church:"us",vonneumann:"hu",hcartan:"fr",tucker:"ot",mazur:"pl",godel:"at",hahn:"at",davenport:"uk",kleene:"us",steenrod:"us",fjohn:"de",turing:"uk",gelfand:"ru",erdos:"hu",valiron:"fr",banach:"pl",hodge:"uk",lschwartz:"fr",lax:"hu",serre:"fr",grothendieck:"fr",nash:"us",atiyah:"uk",stein:"us",browder:"us",sinai:"ru",arnold:"ru",baker:"uk",sullivan:"us",coates:"ot",fefferman:"us",wiles:"uk",donaldson:"uk",mcmullen:"us",perelman:"ru",bhargava:"us",tao:"ot",mirzakhani:"ot",mandelbrot:"fr",voronoy:"ru",sierpinski:"pl",delaunay:"ru",shafarevich:"ru",adaleksandrov:"ru",burago:"ru",lebesgue:"fr",landau:"de",bernays:"ch",siegel:"de",hasse:"de",artin:"at",urysohn:"ru",weil:"fr",dieudonne:"fr",maclane:"us",tate:"us",cohen:"us",conway:"uk",deligne:"ot",chasles:"fr",hanewton:"us",zermelo:"de",takagi:"jp",dehn:"de",haar:"hu",blaschke:"at",khinchin:"ru",ackermann:"de",curry:"us",lavrentyev:"ru",pnovikov:"ru",tarski:"pl",vanderwaerden:"ot",ehresmann:"fr",schnirelmann:"ru",zorn:"de",gelfond:"ru",deuring:"de",pontryagin:"ru",arf:"ot",chern:"ot",witt:"de",gnedenko:"ru",fox:"us",teichmuller:"de",mostowski:"pl",jrobinson:"us",rokhlin:"ru",calderon:"ot",dwork:"us",dynkin:"ru",lang:"us",postnikov:"ru",mdavis:"us",milnor:"us",rabin:"ot",dscott:"us",kirillov:"ru",bmazur:"us",simons:"us",snovikov:"ru",szemeredi:"hu",martinlof:"sc",gromov:"ru",jbernstein:"ru",hitchin:"uk",margulis:"ru",leolevin:"ru",yau:"ot",ramsey:"uk",shidlovskii:"ru",nesterenko:"ru",zudilin:"ru",stieltjes:"ot",runge:"de",hfbaker:"uk",gcyoung:"uk",bachelier:"fr",dickson:"us",rlmoore:"us",gbirkhoff:"us",mriesz:"hu",polya:"hu",jwalexander:"us",mordell:"uk",morse:"us",szego:"hu",trado:"hu",hotelling:"us",mstone:"us",jhcwhitehead:"uk",iyanaga:"jp",whitney:"us",coxeter:"uk",bing:"us",kodaira:"jp",ito:"jp",kiwasawa:"jp",bott:"hu",thom:"fr",merudin:"us",msato:"jp",smale:"us",yoneda:"jp",cartier:"fr",hirsch:"us",douady:"fr",anosov:"ru",palis:"ot",spivak:"us",segal:"uk",mather:"us",thurston:"us",kazhdan:"ru",ribet:"us",bgross:"us",silverman:"us",givental:"ru",poonen:"us",caratheodory:"gr",lindelof:"sc",julia:"fr",walsh:"us",mazurkiewicz:"pl",kuratowski:"pl",ahlfors:"sc",ulam:"pl",doob:"us",turan:"hu",eilenberg:"pl",mackey:"us",halmos:"hu",kaplansky:"ot",bellman:"us",dixmier:"fr",connes:"fr",prokhorov:"ru",haefliger:"ch",shiryaev:"ru",stallings:"us",khovanskii:"ru",freedman:"us",vjones:"ot",kirwan:"uk",vondyck:"de",rademacher:"de",hopf:"de",koopman:"us",lewy:"de",aalbert:"us",morrey:"us",marcinkiewicz:"pl",kac:"pl",eckmann:"ch",henkin:"us",cassels:"uk",kadison:"us",feferman:"us",berezin:"ru",raynaud:"fr",quillen:"us",milne:"ot",shub:"us",pomerance:"us",lusztig:"ot",varchenko:"ru",rubin:"us",rtaylor:"uk",farb:"us",stickelberger:"ch",painleve:"fr",furtwangler:"de",fatou:"fr",hellinger:"de",grobner:"at",rellich:"at",rado:"de",rosser:"us",loeve:"fr",bhneumann:"de",zassenhaus:"de",vaught:"us",moser:"de",dobrushin:"ru",montague:"us",hbass:"us",kochen:"us",verdier:"fr",keisler:"us",illusie:"fr",katok:"ru",guckenheimer:"us",bowen:"us",goldman:"us",goursat:"fr",pade:"fr",widder:"us",ghermann:"de",feller:"ot",fitting:"de",chevalley:"fr",koszul:"fr",godement:"fr",kan:"ot",gweiss:"us",manin:"ru",demazure:"fr",dubrovin:"ru",siebenmann:"ot",kopell:"us",ilyashenko:"ru",eisenbud:"us",devaney:"us",kasparov:"ru",zelevinsky:"ru",drinfeld:"ru",beilinson:"ru",ginzburg:"ru",minsky:"us",behnke:"de",zariski:"us",kstein:"de",gandy:"uk",shapley:"us",hirzebruch:"de",mccarthy:"us",marvminsky:"us",grauert:"de",remmert:"de",hironaka:"jp",michartin:"us",brieskorn:"de",mumford:"us",dfuchs:"ru",berthelot:"fr",shelah:"ot",bogomolov:"ru",bunimovich:"ru",zagier:"us",kolyvagin:"ru",berkovich:"ru",cherednik:"ru",vassiliev:"ru",kapranov:"ru",
fbernstein:"de",neyman:"pl",menger:"at",wald:"hu",dantzig:"us",tukey:"us",smullyan:"us",jthompson:"us",waldhausen:"de",buchstaber:"ru",macpherson:"us",demelo:"ot",kreck:"de",kottwitz:"us",shokurov:"ru",sarnak:"ot",zorich:"ru",voevodsky:"ru",okounkov:"ru",calegari:"ot",rapoport:"at",birkar:"ot",avila:"ot",venkatesh:"ot",scholze:"de",
bochner:"us",estermann:"de",gleason:"us",calabi:"us",roth:"uk",hormander:"sc",palais:"us",minlos:"ru",furstenberg:"ot",lubin:"us",lawvere:"us",uhlenbeck:"us",bollobas:"hu",pesin:"ru",laumon:"fr",skandalis:"fr",tsygan:"ru",borcherds:"uk",pansu:"fr",goncharov:"ru",gowers:"uk",kontsevich:"ru",lafforgue:"fr",heeoh:"ot",ngo:"ot",
jordan:"fr",lie:"sc",blichfeldt:"sc",reidemeister:"de",moufang:"de",magnus:"de",robbins:"us",blackwell:"us",gale:"us",karlin:"us",kuhn:"us",rogers:"us",helgason:"sc",chang:"us",scarf:"us",askey:"us",veech:"us",knapp:"us",cheeger:"us",eliashberg:"ru",bergelson:"ot",oesterle:"fr",rschwartz:"us",seidel:"us",viazovska:"ot",
thue:"sc",skolem:"sc",cramer:"sc",ore:"sc",beurling:"sc",hopper:"us",marshallhall:"us",hunt:"us",gwhitehead:"us",jonsson:"sc",harishchandra:"ot",johnmoore:"us",carleson:"sc",shimura:"jp",feit:"us",gunning:"us",widom:"us",nerode:"us",langlands:"ot",knuth:"us",arthur:"ot",tunnell:"us",sogge:"us",soundararajan:"ot",green:"uk",
hamilton:"ot",sylvester:"uk",boole:"uk",konigsberger:"de",pick:"at",fisher:"uk",loewner:"us",wiener:"us",petrovsky:"ru",taussky:"at",wold:"sc",halperin:"ot",levinson:"us",bers:"us",loomis:"us",selberg:"sc",crrao:"ot",ladyzhenskaya:"ru",oleinik:"ru",uspensky:"ru",solovay:"us",lichtenbaum:"us",sedgewick:"us",sjostrand:"sc",woodin:"us",
betti:"it",dini:"it",bianchi:"it",ricci:"it",levicivita:"it",fubini:"it",yule:"uk",blumenthal:"de",fredholm:"sc",koch:"sc",phragmen:"sc",bendixson:"sc",gentzen:"de",ostrowski:"ru",koebe:"de",fraenkel:"de",rpeter:"hu",friesz:"hu",renyi:"hu",uraltseva:"ru",landis:"ru",kpearson:"uk",epearson:"uk",gosset:"uk",garding:"sc",
korteweg:"ot",schottky:"de",volterra:"it",fricke:"de",kneser:"de",grave:"ru",scheffers:"de",hausdorff:"de",vitali:"it",hamel:"de",lichtenstein:"pl",villat:"fr",sbernstein:"ru",brouwer:"ot",knopp:"de",wedderburn:"uk",vonmises:"at",picone:"it",remak:"de",menshov:"ru",suslin:"ru",chebotaryov:"ru",alfredbrauer:"de",hille:"us",finsler:"ch",nevanlinna:"sc",bergman:"pl",saks:"pl",schauder:"pl",lyusternik:"ru",mandelbrojt:"fr",cartwright:"uk",bari:"ru",ehopf:"de",caccioppoli:"it",hedlund:"us",freudenthal:"ot",fenchel:"de",tikhonov:"ru",leray:"fr",paley:"uk",jatodd:"uk",maltsev:"ru",stiefel:"ch",schutte:"de",jacobson:"us",spencer:"us",nakayama:"jp",doeblin:"fr",shannon:"us",lehmann:"us",lyndon:"us",higman:"uk",isegal:"us",massey:"us",arrow:"us",gorenstein:"us",keller:"us",armandborel:"ch",singer:"us",rudin:"us",kemeny:"us",swinnertondyer:"uk",jllions:"fr",malgrange:"fr",degiorgi:"it",bishop:"us",birch:"uk",nelson:"us",wall:"uk",griffiths:"us",kashiwara:"jp",pllions:"fr",gabai:"us",kronheimer:"uk",
grassmann:"de",peano:"it",post:"us",jessedouglas:"us",stoker:"us",krein:"ru",sobolev:"ru",nirenberg:"us",tits:"ot",ymeyer:"fr",bombieri:"it",varadhan:"ot",lovasz:"hu",mori:"jp",witten:"us",heathbrown:"uk",faltings:"de",bourgain:"ot",zelmanov:"ru",wigderson:"ot",yoccoz:"fr",ambrosio:"it",werner:"fr",smirnov:"ru",villani:"fr",hairer:"at",junehuh:"us",figalli:"it",duminilcopin:"fr",maynard:"uk",
genocchi:"it",keyser:"us",steklov:"ru",gunther:"ru",kasner:"us",denjoy:"fr",vismirnov:"ru",wilder:"us",weinstein:"us",tsen:"ot",libois:"ot",petersson:"de",shoda:"jp",mahler:"de",levitzki:"ot",whyburn:"us",gricci:"it",borsuk:"pl",sperner:"de",marczewski:"pl",frostman:"sc",naimark:"ru",keldysh:"ru",gallai:"hu",kyfan:"ot",choquet:"fr",samelson:"us",szmielew:"pl",samarskii:"ru",vilenkin:"ru",sikorski:"pl",shirshov:"ru",graev:"ru",morawetz:"us",itulcea:"ot",boltyanski:"ru",osserman:"us",nagata:"jp",roquette:"de",gamkrelidze:"ru",omeara:"us",docarmo:"ot",nastold:"de",kostrikin:"ru",wendroff:"us",solonnikov:"ru",tikhomirov:"ru",watanabe:"jp",maskit:"us",golod:"ru",kra:"us",glowinski:"fr",hartshorne:"us",zehnder:"ch",dgross:"us",mherman:"fr",parshin:"ru",jpeckmann:"ch",kawai:"jp",delbaen:"ot",lipton:"us",tartar:"fr",jantzen:"de",masser:"uk",kenig:"us",makarov:"ru",zannier:"it",legall:"fr",mustata:"ot",ellenberg:"us"
};
function nodeFill(d){ return colorMode==="field"?FIELDC[d.fcat] : colorMode==="country"?CCOLOR[d.country] : ERAC[d.era]; }
const PAPER="#f3ead6";
// connected nodes = solid disk with a paper halo; standalone nodes = hollow ring tinted by colour
function circleFill(d){ return d.standalone ? PAPER : nodeFill(d); }
function circleStroke(d){ return d.standalone ? nodeFill(d) : PAPER; }

const N = [
  // id, name, born, died(null=living/unknown), field, era
  ["euclid","Euclid","c.325 BC","c.265 BC","Geometry",0],
  ["archimedes","Archimedes","c.287 BC","c.212 BC","Geometry / mechanics",0],
  ["fermat","Pierre de Fermat","1607","1665","Number theory",0],
  ["descartes","René Descartes","1596","1650","Geometry / analysis",0],
  ["abel","Niels Henrik Abel","1802","1829","Algebra / analysis",0],
  ["galois","Évariste Galois","1811","1832","Group theory",0],
  ["jacobi","Carl G. J. Jacobi","1804","1851","Analysis / NT",0],
  ["cayley","Arthur Cayley","1821","1895","Algebra",0],

  ["barrow","Isaac Barrow","1630","1677","Calculus",1],
  ["newton","Isaac Newton","1643","1727","Calculus / mechanics",1],
  ["cotes","Roger Cotes","1682","1716","Analysis",1],
  ["leibniz","Gottfried Leibniz","1646","1716","Calculus / logic",1],
  ["jbernoulli","Jacob Bernoulli","1655","1705","Calculus / probability",1],
  ["johbernoulli","Johann Bernoulli","1667","1748","Calculus",1],

  ["dbernoulli","Daniel Bernoulli","1700","1782","Fluid dynamics",2],
  ["euler","Leonhard Euler","1707","1783","Analysis / NT / everything",2],
  ["kastner","Abraham G. Kästner","1719","1800","Geometry",2],
  ["lagrange","Joseph-Louis Lagrange","1736","1813","Mechanics / analysis",2],
  ["laplace","Pierre-Simon Laplace","1749","1827","Probability / celestial mech.",2],
  ["pfaff","Johann F. Pfaff","1765","1825","Analysis",2],
  ["fourier","Joseph Fourier","1768","1830","Analysis (Fourier series)",2],
  ["gauss","Carl Friedrich Gauss","1777","1855","Number theory / everything",2],
  ["poisson","Siméon D. Poisson","1781","1840","Mathematical physics",2],
  ["bessel","Friedrich Bessel","1784","1846","Analysis / astronomy",2],
  ["cauchy","Augustin-Louis Cauchy","1789","1857","Analysis",2],
  ["mobius","August F. Möbius","1790","1868","Topology / geometry",2],
  ["gudermann","Christoph Gudermann","1798","1852","Analysis",2],
  ["gerling","Christian L. Gerling","1788","1864","Astronomy / math",2],

  ["lobachevsky","Nikolai Lobachevsky","1792","1856","Non-Euclidean geometry",3],
  ["plucker","Julius Plücker","1801","1868","Geometry",3],
  ["dirichlet","P. G. Lejeune Dirichlet","1805","1859","Number theory / analysis",3],
  ["liouville","Joseph Liouville","1809","1882","Analysis",3],
  ["kummer","Ernst Kummer","1810","1893","Number theory",3],
  ["weierstrass","Karl Weierstrass","1815","1897","Analysis",3],
  ["chebyshev","Pafnuty Chebyshev","1821","1894","Probability / NT",3],
  ["hermite","Charles Hermite","1822","1901","Analysis / NT",3],
  ["eisenstein","Gotthold Eisenstein","1823","1852","Number theory",3],
  ["kronecker","Leopold Kronecker","1823","1891","Algebra / NT",3],
  ["riemann","Bernhard Riemann","1826","1866","Analysis / geometry",3],
  ["dedekind","Richard Dedekind","1831","1916","Algebra / foundations",3],
  ["lipschitz","Rudolf Lipschitz","1832","1903","Analysis",3],
  ["darboux","Gaston Darboux","1842","1917","Differential geometry",3],
  ["schwarz","Hermann A. Schwarz","1843","1921","Complex analysis",3],
  ["mittagleffler","Gösta Mittag-Leffler","1846","1927","Complex analysis",3],
  ["killing","Wilhelm Killing","1847","1923","Lie theory",3],
  ["cantor","Georg Cantor","1845","1918","Set theory",3],
  ["gordan","Paul Gordan","1837","1912","Invariant theory",3],
  ["frobenius","Ferdinand Frobenius","1849","1917","Group theory",3],
  ["klein","Felix Klein","1849","1925","Geometry / Erlangen program",3],
  ["kovalevskaya","Sofia Kovalevskaya","1850","1891","Analysis / mechanics",3],
  ["story","William E. Story","1850","1930","Algebra",3],
  ["lindemann","Ferdinand von Lindemann","1852","1939","Analysis (π transcendence)",3],
  ["poincare","Henri Poincaré","1854","1912","Topology / dynamics",3],
  ["markov","Andrey A. Markov","1856","1922","Probability",3],
  ["picard","Émile Picard","1856","1941","Complex analysis",3],
  ["lyapunov","Aleksandr Lyapunov","1857","1918","Stability theory",3],
  ["hurwitz","Adolf Hurwitz","1859","1919","Analysis / NT",3],
  ["hensel","Kurt Hensel","1861","1941","Number theory (p-adics)",3],
  ["emoore","E. H. Moore","1862","1932","Foundations / algebra",3],
  ["hilbert","David Hilbert","1862","1943","Foundations / everything",3],
  ["minkowski","Hermann Minkowski","1864","1909","Geometry of numbers",3],
  ["hadamard","Jacques Hadamard","1865","1963","Analysis / NT",3],
  ["bocher","Maxime Bôcher","1867","1918","Differential equations",3],
  ["sommerfeld","Arnold Sommerfeld","1868","1951","Mathematical physics",3],
  ["ecartan","Élie Cartan","1869","1951","Lie theory / geometry",3],
  ["egorov","Dmitri Egorov","1869","1931","Real analysis",3],
  ["borel","Émile Borel","1871","1956","Measure theory",3],
  ["eschmidt","Erhard Schmidt","1876","1959","Functional analysis",3],
  ["montel","Paul Montel","1876","1975","Complex analysis",3],
  ["hardy","G. H. Hardy","1877","1947","Number theory / analysis",3],
  ["frechet","Maurice Fréchet","1878","1973","Topology / analysis",3],
  ["veblen","Oswald Veblen","1880","1960","Topology / foundations",3],
  ["fejer","Lipót Fejér","1880","1959","Analysis",3],

  ["enoether","Emmy Noether","1882","1935","Abstract algebra",4],
  ["luzin","Nikolai Luzin","1883","1950","Descriptive set theory",4],
  ["lefschetz","Solomon Lefschetz","1884","1972","Algebraic topology",4],
  ["weyl","Hermann Weyl","1885","1955","Lie groups / analysis",4],
  ["littlewood","J. E. Littlewood","1885","1977","Analysis / NT",4],
  ["levy","Paul Lévy","1886","1971","Probability",4],
  ["bieberbach","Ludwig Bieberbach","1886","1982","Complex analysis",4],
  ["ramanujan","Srinivasa Ramanujan","1887","1920","Number theory",4],
  ["hecke","Erich Hecke","1887","1947","Number theory",4],
  ["steinhaus","Hugo Steinhaus","1887","1972","Functional analysis",4],
  ["courant","Richard Courant","1888","1972","Applied analysis",4],
  ["paleksandrov","Pavel Alexandrov","1896","1982","Topology",4],
  ["titchmarsh","Edward Titchmarsh","1899","1963","Analysis",4],
  ["zygmund","Antoni Zygmund","1900","1992","Harmonic analysis",4],
  ["schur","Issai Schur","1875","1941","Representation theory",4],
  ["friedrichs","Kurt Friedrichs","1901","1982","PDE",4],
  ["brauer","Richard Brauer","1901","1977","Representation theory",4],
  ["kolmogorov","Andrey Kolmogorov","1903","1987","Probability / analysis",4],
  ["church","Alonzo Church","1903","1995","Logic / computability",4],
  ["vonneumann","John von Neumann","1903","1957","Analysis / foundations",4],
  ["hcartan","Henri Cartan","1904","2008","Algebraic topology",4],
  ["tucker","Albert W. Tucker","1905","1995","Topology / optimization",4],
  ["mazur","Stanisław Mazur","1905","1981","Functional analysis",4],
  ["godel","Kurt Gödel","1906","1978","Logic",4],
  ["hahn","Hans Hahn","1879","1934","Functional analysis",4],
  ["davenport","Harold Davenport","1907","1969","Number theory",4],
  ["kleene","Stephen Kleene","1909","1994","Logic / computability",4],
  ["steenrod","Norman Steenrod","1910","1971","Algebraic topology",4],
  ["fjohn","Fritz John","1910","1994","PDE",4],
  ["turing","Alan Turing","1912","1954","Computability",4],
  ["gelfand","Israel Gelfand","1913","2009","Functional analysis",4],
  ["erdos","Paul Erdős","1913","1996","Combinatorics / NT",4],
  ["valiron","Georges Valiron","1884","1955","Complex analysis",4],
  ["banach","Stefan Banach","1892","1945","Functional analysis",4],
  ["hodge","William Hodge","1903","1975","Algebraic geometry",4],

  ["lschwartz","Laurent Schwartz","1915","2002","Distributions",4],
  ["lax","Peter Lax","1926","2025","PDE / numerical",5],
  ["serre","Jean-Pierre Serre","1926",null,"Topology / NT",5],
  ["grothendieck","Alexander Grothendieck","1928","2014","Algebraic geometry",5],
  ["nash","John Nash","1928","2015","Geometry / game theory",5],
  ["atiyah","Michael Atiyah","1929","2019","Topology / index theory",5],
  ["stein","Elias Stein","1931","2018","Harmonic analysis",5],
  ["browder","William Browder","1934",null,"Topology",5],
  ["sinai","Yakov Sinai","1935",null,"Dynamical systems",5],
  ["arnold","Vladimir Arnold","1937","2010","Dynamical systems",5],
  ["baker","Alan Baker","1939","2018","Number theory",5],
  ["sullivan","Dennis Sullivan","1941",null,"Topology",5],
  ["coates","John Coates","1945","2022","Number theory",5],
  ["fefferman","Charles Fefferman","1949",null,"Analysis",5],
  ["wiles","Andrew Wiles","1953",null,"Number theory",5],
  ["donaldson","Simon Donaldson","1957",null,"Geometry / topology",5],
  ["mcmullen","Curtis McMullen","1958",null,"Dynamics / geometry",5],
  ["perelman","Grigori Perelman","1966",null,"Geometric analysis",5],
  ["bhargava","Manjul Bhargava","1974",null,"Number theory",5],
  ["tao","Terence Tao","1975",null,"Harmonic analysis / NT",5],
  ["mirzakhani","Maryam Mirzakhani","1977","2017","Geometry / dynamics",5],
  ["mandelbrot","Benoit Mandelbrot","1924","2010","Fractal geometry",5],
  ["voronoy","Georgy Voronoy","1868","1908","Number theory",3],
  ["sierpinski","Wacław Sierpiński","1882","1969","Set theory / topology",4],
  ["delaunay","Boris Delaunay","1890","1980","Geometry / crystallography",4],
  ["shafarevich","Igor Shafarevich","1923","2017","Algebraic geometry / NT",4],
  ["adaleksandrov","Aleksandr D. Aleksandrov","1912","1999","Geometry",4],
  ["burago","Yuri Burago","1936",null,"Geometry",5],
  ["lebesgue","Henri Lebesgue","1875","1941","Measure / integration",3],
  ["landau","Edmund Landau","1877","1938","Analytic number theory",3],
  ["bernays","Paul Bernays","1888","1977","Logic",4],
  ["siegel","Carl Ludwig Siegel","1897","1981","Number theory",4],
  ["hasse","Helmut Hasse","1898","1979","Number theory",4],
  ["artin","Emil Artin","1898","1962","Algebra / number theory",4],
  ["urysohn","Pavel Urysohn","1898","1924","Topology",4],
  ["weil","André Weil","1906","1998","Number theory / alg. geom.",4],
  ["dieudonne","Jean Dieudonné","1906","1992","Analysis / Bourbaki",4],
  ["maclane","Saunders Mac Lane","1909","2005","Category theory",4],
  ["tate","John Tate","1925","2019","Number theory",5],
  ["cohen","Paul Cohen","1934","2007","Logic / set theory",5],
  ["conway","John H. Conway","1937","2020","Algebra / combinatorics",5],
  ["deligne","Pierre Deligne","1944",null,"Algebraic geometry",5],
  ["chasles","Michel Chasles","1793","1880","Projective geometry",2],
  ["hanewton","Hubert A. Newton","1830","1896","Mathematics / astronomy",3],
  ["zermelo","Ernst Zermelo","1871","1953","Set theory",3],
  ["takagi","Teiji Takagi","1875","1960","Number theory (class field)",3],
  ["dehn","Max Dehn","1878","1952","Topology / geometry",4],
  ["haar","Alfréd Haar","1885","1933","Analysis (Haar measure)",4],
  ["blaschke","Wilhelm Blaschke","1885","1962","Differential geometry",4],
  ["khinchin","Aleksandr Khinchin","1894","1959","Probability",4],
  ["ackermann","Wilhelm Ackermann","1896","1962","Logic",4],
  ["curry","Haskell Curry","1900","1982","Logic (combinators)",4],
  ["lavrentyev","Mikhail Lavrentyev","1900","1980","Analysis",4],
  ["pnovikov","Pyotr Novikov","1901","1975","Logic / group theory",4],
  ["tarski","Alfred Tarski","1901","1983","Logic",4],
  ["vanderwaerden","B. L. van der Waerden","1903","1996","Algebra",4],
  ["ehresmann","Charles Ehresmann","1905","1979","Differential geometry",4],
  ["schnirelmann","Lev Schnirelmann","1905","1938","Topology / number theory",4],
  ["zorn","Max Zorn","1906","1993","Set theory / algebra",4],
  ["gelfond","Alexander Gelfond","1906","1968","Number theory",4],
  ["deuring","Max Deuring","1907","1984","Number theory",4],
  ["pontryagin","Lev Pontryagin","1908","1988","Topology / control",4],
  ["arf","Cahit Arf","1910","1997","Number theory (Arf invariant)",4],
  ["chern","Shiing-Shen Chern","1911","2004","Differential geometry",4],
  ["witt","Ernst Witt","1911","1991","Algebra (Witt vectors)",4],
  ["gnedenko","Boris Gnedenko","1912","1995","Probability",4],
  ["fox","Ralph Fox","1913","1973","Topology (knot theory)",4],
  ["teichmuller","Oswald Teichmüller","1913","1943","Complex analysis",4],
  ["mostowski","Andrzej Mostowski","1913","1975","Logic",4],
  ["jrobinson","Julia Robinson","1919","1985","Logic / number theory",4],
  ["rokhlin","Vladimir Rokhlin","1919","1984","Topology / ergodic theory",4],
  ["calderon","Alberto Calderón","1920","1998","Harmonic analysis",4],
  ["dwork","Bernard Dwork","1923","1998","Number theory (p-adic)",4],
  ["dynkin","Eugene Dynkin","1924","2014","Lie theory / probability",4],
  ["lang","Serge Lang","1927","2005","Number theory",4],
  ["postnikov","Mikhail Postnikov","1927","2004","Topology",4],
  ["mdavis","Martin Davis","1928","2023","Logic / computability",4],
  ["milnor","John Milnor","1931",null,"Topology",5],
  ["rabin","Michael O. Rabin","1931",null,"Computer science / logic",5],
  ["dscott","Dana Scott","1932",null,"Logic / computer science",5],
  ["kirillov","Alexandre Kirillov","1936",null,"Representation theory",5],
  ["bmazur","Barry Mazur","1937",null,"Number theory / topology",5],
  ["simons","James Simons","1938","2024","Differential geometry",5],
  ["snovikov","Sergei Novikov","1938","2024","Topology",5],
  ["szemeredi","Endre Szemerédi","1940",null,"Combinatorics",5],
  ["martinlof","Per Martin-Löf","1942",null,"Logic / type theory",5],
  ["gromov","Mikhail Gromov","1943",null,"Geometry / group theory",5],
  ["jbernstein","Joseph Bernstein","1945",null,"Representation theory",5],
  ["hitchin","Nigel Hitchin","1946",null,"Geometry",5],
  ["margulis","Grigory Margulis","1946",null,"Lie groups / ergodic theory",5],
  ["leolevin","Leonid Levin","1948",null,"Complexity theory",5],
  ["yau","Shing-Tung Yau","1949",null,"Geometry",5],
  ["ramsey","Frank P. Ramsey","1903","1930","Combinatorics / logic",4],
  ["shidlovskii","Andrei Shidlovskii","1915","2007","Transcendence theory",4],
  ["nesterenko","Yuri Nesterenko","1946",null,"Transcendental number theory",5],
  ["zudilin","Wadim Zudilin","1973",null,"Number theory (zeta values)",5],
  ["stieltjes","Thomas Stieltjes","1856","1894","Analysis (continued fractions)",3],
  ["runge","Carl Runge","1856","1927","Numerical analysis",3],
  ["hfbaker","Henry F. Baker","1866","1956","Geometry",3],
  ["gcyoung","Grace Chisholm Young","1868","1944","Analysis",3],
  ["bachelier","Louis Bachelier","1870","1946","Probability (finance)",3],
  ["dickson","Leonard Dickson","1874","1954","Algebra / number theory",3],
  ["rlmoore","Robert Lee Moore","1882","1974","Topology",4],
  ["gbirkhoff","George D. Birkhoff","1884","1944","Dynamical systems",4],
  ["mriesz","Marcel Riesz","1886","1969","Analysis",4],
  ["polya","George Pólya","1887","1985","Analysis / heuristics",4],
  ["jwalexander","James W. Alexander","1888","1971","Topology",4],
  ["mordell","Louis Mordell","1888","1972","Number theory",4],
  ["morse","Marston Morse","1892","1977","Topology (Morse theory)",4],
  ["szego","Gábor Szegő","1895","1985","Analysis",4],
  ["trado","Tibor Radó","1895","1965","Analysis",4],
  ["hotelling","Harold Hotelling","1895","1973","Statistics",4],
  ["mstone","Marshall Stone","1903","1989","Functional analysis",4],
  ["jhcwhitehead","J. H. C. Whitehead","1904","1960","Topology",4],
  ["iyanaga","Shokichi Iyanaga","1906","2006","Number theory",4],
  ["whitney","Hassler Whitney","1907","1989","Topology",4],
  ["coxeter","H. S. M. Coxeter","1907","2003","Geometry",4],
  ["bing","R. H. Bing","1914","1986","Topology",4],
  ["kodaira","Kunihiko Kodaira","1915","1997","Algebraic geometry",4],
  ["ito","Kiyoshi Itô","1915","2008","Probability (Itô calculus)",4],
  ["kiwasawa","Kenkichi Iwasawa","1917","1998","Number theory (Iwasawa theory)",4],
  ["bott","Raoul Bott","1923","2005","Topology",4],
  ["thom","René Thom","1923","2002","Topology (cobordism)",4],
  ["merudin","Mary Ellen Rudin","1924","2013","Set-theoretic topology",4],
  ["msato","Mikio Sato","1928","2023","Algebraic analysis",4],
  ["smale","Stephen Smale","1930",null,"Topology / dynamics",5],
  ["yoneda","Nobuo Yoneda","1930","1996","Category theory",5],
  ["cartier","Pierre Cartier","1932","2024","Algebra / geometry",5],
  ["hirsch","Morris Hirsch","1933",null,"Dynamical systems",5],
  ["douady","Adrien Douady","1935","2006","Complex dynamics",5],
  ["anosov","Dmitri Anosov","1936","2014","Dynamical systems",5],
  ["palis","Jacob Palis","1940",null,"Dynamical systems",5],
  ["spivak","Michael Spivak","1940","2010","Differential geometry",5],
  ["segal","Graeme Segal","1941",null,"Topology",5],
  ["mather","John Mather","1942","2017","Singularity theory",5],
  ["thurston","William Thurston","1946","2012","Geometry / topology",5],
  ["kazhdan","David Kazhdan","1946",null,"Representation theory",5],
  ["ribet","Ken Ribet","1948",null,"Number theory",5],
  ["bgross","Benedict Gross","1950",null,"Number theory",5],
  ["silverman","Joseph Silverman","1955",null,"Number theory (elliptic curves)",5],
  ["givental","Alexander Givental","1958",null,"Symplectic geometry",5],
  ["poonen","Bjorn Poonen","1968",null,"Number theory",5],
  ["caratheodory","Constantin Carathéodory","1873","1950","Analysis / measure theory",3],
  ["lindelof","Ernst Lindelöf","1870","1946","Complex analysis",3],
  ["julia","Gaston Julia","1893","1978","Complex dynamics (Julia sets)",4],
  ["walsh","Joseph L. Walsh","1895","1973","Approximation theory",4],
  ["mazurkiewicz","Stefan Mazurkiewicz","1888","1945","Topology",4],
  ["kuratowski","Kazimierz Kuratowski","1896","1980","Topology / set theory",4],
  ["ahlfors","Lars Ahlfors","1907","1996","Complex analysis",4],
  ["ulam","Stanisław Ulam","1909","1984","Set theory / computation",4],
  ["doob","Joseph L. Doob","1910","2004","Probability (martingales)",4],
  ["turan","Pál Turán","1910","1976","Number theory / combinatorics",4],
  ["eilenberg","Samuel Eilenberg","1913","1998","Category theory / topology",4],
  ["mackey","George Mackey","1916","2006","Functional analysis",4],
  ["halmos","Paul Halmos","1916","2006","Operator theory / exposition",4],
  ["kaplansky","Irving Kaplansky","1917","2006","Algebra",4],
  ["bellman","Richard Bellman","1920","1984","Dynamic programming",4],
  ["dixmier","Jacques Dixmier","1924",null,"Operator algebras",4],
  ["connes","Alain Connes","1947",null,"Operator algebras / geometry",5],
  ["prokhorov","Yuri Prokhorov","1929","2013","Probability",5],
  ["haefliger","André Haefliger","1929","2023","Topology",5],
  ["shiryaev","Albert Shiryaev","1934",null,"Probability",5],
  ["stallings","John Stallings","1935","2008","Geometric topology",5],
  ["khovanskii","Askold Khovanskii","1947",null,"Algebra / geometry",5],
  ["freedman","Michael Freedman","1951",null,"Topology (4-manifolds)",5],
  ["vjones","Vaughan Jones","1952","2020","Operator algebras / knots",5],
  ["kirwan","Frances Kirwan","1959",null,"Algebraic geometry",5],
  ["vondyck","Walther von Dyck","1856","1934","Group theory",3],
  ["rademacher","Hans Rademacher","1892","1969","Number theory / analysis",4],
  ["hopf","Heinz Hopf","1894","1971","Topology",4],
  ["koopman","Bernard Koopman","1900","1981","Dynamical systems / OR",4],
  ["lewy","Hans Lewy","1904","1988","Partial differential equations",4],
  ["aalbert","A. Adrian Albert","1905","1972","Algebra",4],
  ["morrey","Charles B. Morrey","1907","1984","PDE / analysis",4],
  ["marcinkiewicz","Józef Marcinkiewicz","1910","1940","Analysis",4],
  ["kac","Mark Kac","1914","1984","Probability",4],
  ["eckmann","Beno Eckmann","1917","2008","Topology",4],
  ["henkin","Leon Henkin","1921","2006","Logic",4],
  ["cassels","J. W. S. Cassels","1922","2015","Number theory",4],
  ["kadison","Richard Kadison","1925","2018","Operator algebras",5],
  ["feferman","Solomon Feferman","1928","2016","Logic",5],
  ["berezin","Felix Berezin","1931","1980","Mathematical physics",5],
  ["raynaud","Michel Raynaud","1938","2018","Algebraic geometry",5],
  ["quillen","Daniel Quillen","1940","2011","Algebraic K-theory / topology",5],
  ["milne","James Milne","1942",null,"Number theory / arithmetic geometry",5],
  ["shub","Mike Shub","1943",null,"Dynamical systems",5],
  ["pomerance","Carl Pomerance","1944",null,"Number theory",5],
  ["lusztig","George Lusztig","1946",null,"Representation theory",5],
  ["varchenko","Alexander Varchenko","1949",null,"Geometry / analysis",5],
  ["rubin","Karl Rubin","1956",null,"Number theory",5],
  ["rtaylor","Richard Taylor","1962",null,"Number theory",5],
  ["farb","Benson Farb","1967",null,"Geometric topology",5],
  ["stickelberger","Ludwig Stickelberger","1850","1936","Number theory",3],
  ["painleve","Paul Painlevé","1863","1933","Analysis (differential equations)",3],
  ["furtwangler","Philipp Furtwängler","1869","1940","Number theory (class field)",3],
  ["fatou","Pierre Fatou","1878","1929","Complex dynamics",3],
  ["hellinger","Ernst Hellinger","1883","1950","Analysis",3],
  ["grobner","Wolfgang Gröbner","1899","1980","Algebra (Gröbner bases)",4],
  ["rellich","Franz Rellich","1906","1955","Functional analysis / PDE",4],
  ["rado","Richard Rado","1906","1989","Combinatorics",4],
  ["rosser","J. Barkley Rosser","1907","1989","Logic",4],
  ["loeve","Michel Loève","1907","1979","Probability",4],
  ["bhneumann","Bernhard H. Neumann","1909","2002","Group theory",4],
  ["zassenhaus","Hans Zassenhaus","1912","1991","Group theory",4],
  ["vaught","Robert Vaught","1926","2002","Logic (model theory)",4],
  ["moser","Jürgen Moser","1928","1999","Dynamical systems / PDE",4],
  ["dobrushin","Roland Dobrushin","1929","1995","Probability",5],
  ["montague","Richard Montague","1930","1971","Logic",5],
  ["hbass","Hyman Bass","1932",null,"Algebra (K-theory)",5],
  ["kochen","Simon Kochen","1934",null,"Logic / number theory",5],
  ["verdier","Jean-Louis Verdier","1935","1989","Algebraic geometry",5],
  ["keisler","H. Jerome Keisler","1936",null,"Logic (model theory)",5],
  ["illusie","Luc Illusie","1940",null,"Algebraic geometry",5],
  ["katok","Anatole Katok","1944","2018","Dynamical systems",5],
  ["guckenheimer","John Guckenheimer","1945",null,"Dynamical systems",5],
  ["bowen","Rufus Bowen","1947","1978","Dynamical systems",5],
  ["goldman","William Goldman","1955",null,"Geometry / topology",5],
  ["goursat","Édouard Goursat","1858","1936","Analysis",3],
  ["pade","Henri Padé","1863","1953","Analysis (Padé approximants)",3],
  ["widder","David Widder","1898","1990","Analysis (Laplace transform)",4],
  ["ghermann","Grete Hermann","1901","1984","Algebra (constructive)",4],
  ["feller","William Feller","1906","1970","Probability",4],
  ["fitting","Hans Fitting","1906","1938","Group theory",4],
  ["chevalley","Claude Chevalley","1909","1984","Algebra / group theory",4],
  ["koszul","Jean-Louis Koszul","1921","2018","Lie theory / algebra",4],
  ["godement","Roger Godement","1921","2016","Analysis / automorphic forms",4],
  ["kan","Daniel Kan","1927","2013","Algebraic topology",4],
  ["gweiss","Guido Weiss","1928","2021","Harmonic analysis",4],
  ["manin","Yuri Manin","1937","2023","Algebraic geometry",5],
  ["demazure","Michel Demazure","1937",null,"Algebraic geometry",5],
  ["dubrovin","Boris Dubrovin","1950","2019","Integrable systems / geometry",5],
  ["siebenmann","Laurent Siebenmann","1939",null,"Geometric topology",5],
  ["kopell","Nancy Kopell","1942",null,"Applied dynamics",5],
  ["ilyashenko","Yulij Ilyashenko","1943",null,"Dynamical systems",5],
  ["eisenbud","David Eisenbud","1947",null,"Commutative algebra",5],
  ["devaney","Robert Devaney","1948",null,"Dynamical systems",5],
  ["kasparov","Gennadi Kasparov","1948",null,"Operator algebras (K-theory)",5],
  ["zelevinsky","Andrei Zelevinsky","1953","2013","Algebra (cluster algebras)",5],
  ["drinfeld","Vladimir Drinfeld","1954",null,"Geometry / quantum groups",5],
  ["beilinson","Alexander Beilinson","1957",null,"Arithmetic geometry",5],
  ["ginzburg","Victor Ginzburg","1957",null,"Representation theory",5],
  ["minsky","Yair Minsky","1962",null,"Geometry / topology",5],
  ["behnke","Heinrich Behnke","1898","1979","Complex analysis",4],
  ["zariski","Oscar Zariski","1899","1986","Algebraic geometry",4],
  ["kstein","Karl Stein","1913","2000","Complex analysis (Stein manifolds)",4],
  ["gandy","Robin Gandy","1919","1995","Logic",4],
  ["shapley","Lloyd Shapley","1923","2016","Game theory",4],
  ["hirzebruch","Friedrich Hirzebruch","1927","2012","Topology / algebraic geometry",4],
  ["mccarthy","John McCarthy","1927","2011","Logic / computer science",4],
  ["marvminsky","Marvin Minsky","1927","2016","Computer science / AI",4],
  ["grauert","Hans Grauert","1930","2011","Complex analysis (several variables)",5],
  ["remmert","Reinhold Remmert","1930","2016","Complex analysis",5],
  ["hironaka","Heisuke Hironaka","1931",null,"Algebraic geometry",5],
  ["michartin","Michael Artin","1934",null,"Algebraic geometry",5],
  ["brieskorn","Egbert Brieskorn","1936","2013","Topology / singularities",5],
  ["mumford","David Mumford","1937",null,"Algebraic geometry / vision",5],
  ["dfuchs","Dmitry Fuchs","1939",null,"Topology / algebra",5],
  ["berthelot","Pierre Berthelot","1943",null,"Algebraic geometry",5],
  ["shelah","Saharon Shelah","1945",null,"Logic (set / model theory)",5],
  ["bogomolov","Fedor Bogomolov","1946",null,"Algebraic geometry",5],
  ["bunimovich","Leonid Bunimovich","1947",null,"Dynamical systems",5],
  ["zagier","Don Zagier","1951",null,"Number theory / modular forms",5],
  ["kolyvagin","Victor Kolyvagin","1955",null,"Number theory",5],
  ["berkovich","Vladimir Berkovich","1955",null,"Arithmetic geometry",5],
  ["cherednik","Ivan Cherednik","1955",null,"Representation theory",5],
  ["vassiliev","Victor Vassiliev","1956",null,"Topology (knot invariants)",5],
  ["kapranov","Mikhail Kapranov","1962",null,"Algebraic geometry / category theory",5],
  ["fbernstein","Felix Bernstein","1878","1956","Set theory / statistics",3],
  ["neyman","Jerzy Neyman","1894","1981","Statistics",4],
  ["menger","Karl Menger","1902","1985","Topology / geometry",4],
  ["wald","Abraham Wald","1902","1950","Statistics",4],
  ["dantzig","George Dantzig","1914","2005","Optimization (linear programming)",4],
  ["tukey","John Tukey","1915","2000","Statistics",4],
  ["smullyan","Raymond Smullyan","1919","2017","Logic",4],
  ["jthompson","John G. Thompson","1932",null,"Group theory",5],
  ["waldhausen","Friedhelm Waldhausen","1938",null,"Topology",5],
  ["buchstaber","Victor Buchstaber","1943",null,"Topology",5],
  ["macpherson","Robert MacPherson","1944",null,"Topology (intersection homology)",5],
  ["demelo","Welington de Melo","1946","2016","Dynamical systems",5],
  ["kreck","Matthias Kreck","1947",null,"Topology",5],
  ["kottwitz","Robert Kottwitz","1950",null,"Number theory",5],
  ["shokurov","Vyacheslav Shokurov","1950",null,"Algebraic geometry",5],
  ["sarnak","Peter Sarnak","1953",null,"Number theory / analysis",5],
  ["zorich","Anton Zorich","1962",null,"Dynamical systems / geometry",5],
  ["voevodsky","Vladimir Voevodsky","1966","2017","Algebraic geometry / homotopy",5],
  ["okounkov","Andrei Okounkov","1969",null,"Representation theory / probability",5],
  ["calegari","Danny Calegari","1972",null,"Geometric topology",5],
  ["rapoport","Michael Rapoport","1948",null,"Arithmetic geometry",5],
  ["birkar","Caucher Birkar","1978",null,"Algebraic geometry",5],
  ["avila","Artur Avila","1979",null,"Dynamical systems",5],
  ["venkatesh","Akshay Venkatesh","1981",null,"Number theory",5],
  ["scholze","Peter Scholze","1987",null,"Arithmetic geometry",5],
  ["bochner","Salomon Bochner","1899","1982","Analysis",4],
  ["estermann","Theodor Estermann","1902","1991","Analytic number theory",4],
  ["gleason","Andrew Gleason","1921","2008","Analysis",4],
  ["calabi","Eugenio Calabi","1923","2023","Differential geometry",4],
  ["roth","Klaus Roth","1925","2015","Number theory",4],
  ["hormander","Lars Hörmander","1931","2012","PDE / microlocal analysis",5],
  ["palais","Richard Palais","1931",null,"Differential geometry",5],
  ["minlos","Robert Minlos","1931","2018","Probability / math physics",5],
  ["furstenberg","Hillel Furstenberg","1935",null,"Ergodic theory / dynamics",5],
  ["lubin","Jonathan Lubin","1936",null,"Number theory",5],
  ["lawvere","F. William Lawvere","1937","2023","Category theory / logic",5],
  ["uhlenbeck","Karen Uhlenbeck","1942",null,"Geometric analysis",5],
  ["bollobas","Béla Bollobás","1943",null,"Combinatorics",5],
  ["pesin","Yakov Pesin","1946",null,"Dynamical systems",5],
  ["laumon","Gérard Laumon","1952",null,"Arithmetic geometry",5],
  ["skandalis","Georges Skandalis","1955",null,"Operator algebras",5],
  ["tsygan","Boris Tsygan","1959",null,"Algebra (cyclic homology)",5],
  ["borcherds","Richard Borcherds","1959",null,"Algebra (vertex algebras)",5],
  ["pansu","Pierre Pansu","1959",null,"Differential geometry",5],
  ["goncharov","Alexander Goncharov","1960",null,"Arithmetic geometry",5],
  ["gowers","Timothy Gowers","1963",null,"Combinatorics / analysis",5],
  ["kontsevich","Maxim Kontsevich","1964",null,"Geometry / mathematical physics",5],
  ["lafforgue","Laurent Lafforgue","1966",null,"Number theory (Langlands)",5],
  ["heeoh","Hee Oh","1969",null,"Dynamical systems",5],
  ["ngo","Ngô Bảo Châu","1972",null,"Number theory (Langlands)",5],
  ["jordan","Camille Jordan","1838","1922","Algebra / group theory",3],
  ["lie","Sophus Lie","1842","1899","Transformation groups / Lie theory",3],
  ["blichfeldt","Hans Blichfeldt","1873","1945","Group theory",3],
  ["reidemeister","Kurt Reidemeister","1893","1971","Topology (knot theory)",4],
  ["moufang","Ruth Moufang","1905","1977","Geometry / algebra",4],
  ["magnus","Wilhelm Magnus","1907","1990","Group theory",4],
  ["robbins","Herbert Robbins","1915","2001","Probability / statistics",4],
  ["blackwell","David Blackwell","1919","2010","Probability / statistics",4],
  ["gale","David Gale","1921","2008","Game theory / optimization",4],
  ["karlin","Samuel Karlin","1924","2007","Probability / mathematical biology",4],
  ["kuhn","Harold Kuhn","1925","2014","Game theory / optimization",4],
  ["rogers","Hartley Rogers","1926","2015","Logic (recursion theory)",4],
  ["helgason","Sigurður Helgason","1927",null,"Differential geometry / Lie groups",4],
  ["chang","Chen Chung Chang","1927","2014","Logic (model theory)",4],
  ["scarf","Herbert Scarf","1930","2015","Mathematical economics",5],
  ["askey","Richard Askey","1933","2019","Analysis (special functions)",5],
  ["veech","William Veech","1938","2016","Dynamical systems",5],
  ["knapp","Anthony Knapp","1941",null,"Representation theory",5],
  ["cheeger","Jeff Cheeger","1943",null,"Differential geometry",5],
  ["eliashberg","Yakov Eliashberg","1946",null,"Symplectic / contact topology",5],
  ["bergelson","Vitaly Bergelson","1950",null,"Ergodic theory / dynamics",5],
  ["oesterle","Joseph Oesterlé","1954",null,"Number theory",5],
  ["rschwartz","Richard Evan Schwartz","1966",null,"Geometry / dynamics",5],
  ["seidel","Paul Seidel","1970",null,"Symplectic topology",5],
  ["viazovska","Maryna Viazovska","1984",null,"Number theory (sphere packing)",5],
  ["thue","Axel Thue","1863","1922","Number theory / combinatorics",3],
  ["skolem","Thoralf Skolem","1887","1963","Logic / number theory",3],
  ["cramer","Harald Cramér","1893","1985","Probability / statistics",4],
  ["ore","Øystein Ore","1899","1968","Algebra / graph theory",4],
  ["beurling","Arne Beurling","1905","1986","Harmonic analysis",4],
  ["hopper","Grace Hopper","1906","1992","Computer science",4],
  ["marshallhall","Marshall Hall Jr.","1910","1990","Combinatorics / group theory",4],
  ["hunt","Gilbert Hunt","1916","2008","Probability / potential theory",4],
  ["gwhitehead","George W. Whitehead","1918","2004","Topology",4],
  ["jonsson","Bjarni Jónsson","1920","2016","Logic / algebra",4],
  ["harishchandra","Harish-Chandra","1923","1983","Representation theory",4],
  ["johnmoore","John C. Moore","1923","2016","Topology",4],
  ["carleson","Lennart Carleson","1928",null,"Harmonic analysis",4],
  ["shimura","Goro Shimura","1930","2019","Number theory",5],
  ["feit","Walter Feit","1930","2004","Group theory",5],
  ["gunning","Robert Gunning","1931",null,"Complex analysis",5],
  ["widom","Harold Widom","1932","2021","Analysis / random matrices",5],
  ["nerode","Anil Nerode","1932",null,"Logic / computer science",5],
  ["langlands","Robert Langlands","1936",null,"Number theory (Langlands program)",5],
  ["knuth","Donald Knuth","1938",null,"Computer science / algorithms",5],
  ["arthur","James Arthur","1944",null,"Number theory (trace formula)",5],
  ["tunnell","Jerrold Tunnell","1950",null,"Number theory",5],
  ["sogge","Christopher Sogge","1960",null,"Harmonic analysis / PDE",5],
  ["soundararajan","Kannan Soundararajan","1973",null,"Analytic number theory",5],
  ["green","Ben Green","1977",null,"Number theory / combinatorics",5],
  ["hamilton","William Rowan Hamilton","1805","1865","Algebra (quaternions)",3],
  ["sylvester","James Joseph Sylvester","1814","1897","Algebra / invariant theory",3],
  ["boole","George Boole","1815","1864","Logic / algebra",3],
  ["konigsberger","Leo Königsberger","1837","1921","Analysis",3],
  ["pick","Georg Pick","1859","1942","Analysis / geometry",3],
  ["fisher","Ronald Fisher","1890","1962","Statistics / genetics",4],
  ["loewner","Charles Loewner","1893","1968","Complex analysis",4],
  ["wiener","Norbert Wiener","1894","1964","Analysis / cybernetics",4],
  ["petrovsky","Ivan Petrovsky","1901","1973","Partial differential equations",4],
  ["taussky","Olga Taussky-Todd","1906","1995","Number theory / matrix theory",4],
  ["wold","Herman Wold","1908","1992","Statistics / econometrics",4],
  ["halperin","Israel Halperin","1911","2007","Functional analysis",4],
  ["levinson","Norman Levinson","1912","1975","Analysis / number theory",4],
  ["bers","Lipman Bers","1914","1993","Complex analysis / Teichmüller theory",4],
  ["loomis","Lynn Loomis","1915","1994","Harmonic analysis",4],
  ["selberg","Atle Selberg","1917","2007","Number theory",4],
  ["crrao","C. R. Rao","1920","2023","Statistics",4],
  ["ladyzhenskaya","Olga Ladyzhenskaya","1922","2004","Partial differential equations",4],
  ["oleinik","Olga Oleinik","1925","2001","Partial differential equations",4],
  ["uspensky","Vladimir Uspensky","1930","2018","Logic / computability",5],
  ["solovay","Robert Solovay","1938",null,"Logic / set theory",5],
  ["lichtenbaum","Stephen Lichtenbaum","1939",null,"Number theory / K-theory",5],
  ["sedgewick","Robert Sedgewick","1946",null,"Computer science / algorithms",5],
  ["sjostrand","Johannes Sjöstrand","1947",null,"PDE / microlocal analysis",5],
  ["woodin","W. Hugh Woodin","1955",null,"Logic / set theory",5],
  ["betti","Enrico Betti","1823","1892","Topology / mathematical physics",3],
  ["dini","Ulisse Dini","1845","1918","Analysis",3],
  ["yule","George Udny Yule","1871","1951","Statistics",3],
  ["ricci","Gregorio Ricci-Curbastro","1853","1925","Differential geometry / tensor calculus",3],
  ["blumenthal","Otto Blumenthal","1876","1944","Analysis",3],
  ["bianchi","Luigi Bianchi","1856","1928","Differential geometry",3],
  ["kpearson","Karl Pearson","1857","1936","Statistics",3],
  ["koebe","Paul Koebe","1882","1945","Complex analysis",3],
  ["bendixson","Ivar Bendixson","1861","1935","Analysis / dynamical systems",3],
  ["phragmen","Edvard Phragmén","1863","1937","Analysis",3],
  ["fredholm","Ivar Fredholm","1866","1927","Integral equations / analysis",3],
  ["koch","Helge von Koch","1870","1924","Analysis / fractals",3],
  ["ostrowski","Alexander Ostrowski","1893","1986","Number theory / analysis",4],
  ["levicivita","Tullio Levi-Civita","1873","1941","Differential geometry",3],
  ["gosset","William Sealy Gosset","1876","1937","Statistics",3],
  ["fubini","Guido Fubini","1879","1943","Analysis",3],
  ["friesz","Frigyes Riesz","1880","1956","Functional analysis",3],
  ["fraenkel","Abraham Fraenkel","1891","1965","Logic / set theory",4],
  ["epearson","Egon Pearson","1895","1980","Statistics",4],
  ["rpeter","Rózsa Péter","1905","1977","Logic / recursion theory",4],
  ["gentzen","Gerhard Gentzen","1909","1945","Logic / proof theory",4],
  ["garding","Lars Gårding","1919","2014","PDE / analysis",4],
  ["landis","Evgenii Landis","1921","1997","Partial differential equations",4],
  ["renyi","Alfréd Rényi","1921","1970","Probability / information theory",4],
  ["uraltseva","Nina Uraltseva","1934",null,"Partial differential equations",5],
  ["korteweg","Diederik Korteweg","1848","1941","Applied mathematics (KdV)",3],
  ["schottky","Friedrich Schottky","1851","1935","Complex analysis",3],
  ["volterra","Vito Volterra","1860","1940","Integral equations / mathematical physics",3],
  ["fricke","Robert Fricke","1861","1930","Automorphic functions",3],
  ["kneser","Adolf Kneser","1862","1930","Calculus of variations",3],
  ["grave","Dmitry Grave","1863","1939","Algebra / number theory",3],
  ["scheffers","Georg Scheffers","1866","1945","Differential geometry",3],
  ["hausdorff","Felix Hausdorff","1868","1942","Topology / set theory",3],
  ["vitali","Giuseppe Vitali","1875","1932","Real analysis",3],
  ["hamel","Georg Hamel","1877","1954","Mechanics / foundations",3],
  ["lichtenstein","Leon Lichtenstein","1878","1933","PDE / potential theory",3],
  ["villat","Henri Villat","1879","1972","Fluid dynamics",3],
  ["sbernstein","Sergei Bernstein","1880","1968","Analysis / probability",3],
  ["brouwer","L. E. J. Brouwer","1881","1966","Topology / intuitionism",3],
  ["knopp","Konrad Knopp","1882","1957","Analysis (series)",3],
  ["wedderburn","Joseph Wedderburn","1882","1948","Algebra",3],
  ["vonmises","Richard von Mises","1883","1953","Applied mathematics / probability",3],
  ["picone","Mauro Picone","1885","1977","Numerical analysis / PDE",3],
  ["remak","Robert Remak","1888","1942","Group theory",3],
  ["menshov","Dmitri Menshov","1892","1988","Analysis",3],
  ["suslin","Mikhail Suslin","1894","1919","Descriptive set theory",3],
  ["chebotaryov","Nikolai Chebotaryov","1894","1947","Number theory",3],
  ["alfredbrauer","Alfred Brauer","1894","1985","Number theory",3],
  ["hille","Einar Hille","1894","1980","Functional analysis",3],
  ["finsler","Paul Finsler","1894","1970","Differential geometry",3],
  ["nevanlinna","Rolf Nevanlinna","1895","1980","Complex analysis (value distribution)",3],
  ["bergman","Stefan Bergman","1895","1977","Complex analysis (Bergman kernel)",3],
  ["saks","Stanisław Saks","1897","1942","Real analysis",3],
  ["schauder","Juliusz Schauder","1899","1943","Functional analysis",3],
  ["lyusternik","Lazar Lyusternik","1899","1981","Topology / variational calculus",3],
  ["mandelbrojt","Szolem Mandelbrojt","1899","1983","Analysis",3],
  ["cartwright","Mary Cartwright","1900","1998","Dynamical systems",4],
  ["bari","Nina Bari","1901","1961","Analysis (trigonometric series)",4],
  ["ehopf","Eberhard Hopf","1902","1983","Ergodic theory / PDE",4],
  ["caccioppoli","Renato Caccioppoli","1904","1959","Analysis (Caccioppoli sets)",4],
  ["hedlund","Gustav Hedlund","1904","1993","Dynamical systems",4],
  ["freudenthal","Hans Freudenthal","1905","1990","Topology",4],
  ["fenchel","Werner Fenchel","1905","1988","Convex analysis",4],
  ["tikhonov","Andrei Tikhonov","1906","1993","Topology / PDE",4],
  ["leray","Jean Leray","1906","1998","Topology / PDE (sheaves)",4],
  ["paley","Raymond Paley","1907","1933","Harmonic analysis",4],
  ["jatodd","J. A. Todd","1908","1994","Algebraic geometry",4],
  ["maltsev","Anatoly Maltsev","1909","1967","Algebra / logic",4],
  ["stiefel","Eduard Stiefel","1909","1978","Topology / numerical analysis",4],
  ["schutte","Kurt Schütte","1909","1998","Proof theory",4],
  ["jacobson","Nathan Jacobson","1910","1999","Algebra (Jacobson radical)",4],
  ["spencer","Donald Spencer","1912","2001","Complex geometry / PDE",4],
  ["nakayama","Tadashi Nakayama","1912","1964","Algebra (Nakayama lemma)",4],
  ["doeblin","Wolfgang Doeblin","1915","1940","Probability",4],
  ["shannon","Claude Shannon","1916","2001","Information theory",4],
  ["lehmann","Erich Lehmann","1917","2009","Statistics",4],
  ["lyndon","Roger Lyndon","1917","1988","Combinatorial group theory",4],
  ["higman","Graham Higman","1917","2008","Group theory",4],
  ["isegal","Irving Segal","1918","1998","Functional analysis / QFT",4],
  ["massey","William Massey","1920","2017","Algebraic topology",4],
  ["arrow","Kenneth Arrow","1921","2017","Mathematical economics",4],
  ["gorenstein","Daniel Gorenstein","1923","1992","Group theory / commutative algebra",4],
  ["keller","Joseph Keller","1923","2016","Applied mathematics",4],
  ["armandborel","Armand Borel","1923","2003","Lie groups / algebraic groups",4],
  ["singer","Isadore Singer","1924","2021","Index theory / geometry",4],
  ["rudin","Mary Ellen Rudin","1924","2013","Set-theoretic topology",4],
  ["kemeny","John Kemeny","1926","1992","Logic / computer science",4],
  ["swinnertondyer","Peter Swinnerton-Dyer","1927","2018","Number theory (BSD)",4],
  ["jllions","Jacques-Louis Lions","1928","2001","PDE / control",4],
  ["malgrange","Bernard Malgrange","1928",null,"Analysis / D-modules",4],
  ["degiorgi","Ennio De Giorgi","1928","1996","PDE / calculus of variations",4],
  ["bishop","Errett Bishop","1928","1983","Constructive analysis",4],
  ["birch","Bryan Birch","1931",null,"Number theory (BSD)",5],
  ["nelson","Edward Nelson","1932","2014","Logic / probability",5],
  ["wall","C. T. C. Wall","1936",null,"Topology (surgery theory)",5],
  ["griffiths","Phillip Griffiths","1938",null,"Algebraic geometry / Hodge theory",5],
  ["kashiwara","Masaki Kashiwara","1947",null,"Algebraic analysis / D-modules",5],
  ["pllions","Pierre-Louis Lions","1956",null,"Partial differential equations",5],
  ["gabai","David Gabai","1958",null,"Low-dimensional topology",5],
  ["kronheimer","Peter Kronheimer","1963",null,"Gauge theory / topology",5],
  ["grassmann","Hermann Grassmann","1809","1877","Linear algebra (exterior algebra)",3],
  ["peano","Giuseppe Peano","1858","1932","Logic / foundations",3],
  ["post","Emil Post","1897","1954","Mathematical logic",3],
  ["jessedouglas","Jesse Douglas","1897","1965","Calculus of variations",3],
  ["stoker","James Stoker","1905","1992","Differential geometry / applied math",4],
  ["krein","Mark Krein","1907","1989","Functional analysis",4],
  ["sobolev","Sergei Sobolev","1908","1989","Functional analysis / PDE",4],
  ["nirenberg","Louis Nirenberg","1925","2020","Partial differential equations",4],
  ["tits","Jacques Tits","1930","2021","Group theory / geometry",5],
  ["ymeyer","Yves Meyer","1939",null,"Harmonic analysis (wavelets)",5],
  ["bombieri","Enrico Bombieri","1940",null,"Number theory",5],
  ["varadhan","S. R. S. Varadhan","1940",null,"Probability (large deviations)",5],
  ["lovasz","László Lovász","1948",null,"Combinatorics",5],
  ["mori","Shigefumi Mori","1951",null,"Algebraic geometry",5],
  ["witten","Edward Witten","1951",null,"Mathematical physics",5],
  ["heathbrown","Roger Heath-Brown","1952",null,"Analytic number theory",5],
  ["faltings","Gerd Faltings","1954",null,"Arithmetic geometry",5],
  ["bourgain","Jean Bourgain","1954","2018","Analysis",5],
  ["zelmanov","Efim Zelmanov","1955",null,"Nonassociative algebra",5],
  ["wigderson","Avi Wigderson","1956",null,"Computational complexity",5],
  ["yoccoz","Jean-Christophe Yoccoz","1957","2016","Dynamical systems",5],
  ["ambrosio","Luigi Ambrosio","1963",null,"Calculus of variations / geometric measure theory",5],
  ["werner","Wendelin Werner","1968",null,"Probability (SLE)",5],
  ["smirnov","Stanislav Smirnov","1970",null,"Probability / complex analysis",5],
  ["villani","Cédric Villani","1973",null,"Optimal transport / kinetic theory",5],
  ["hairer","Martin Hairer","1975",null,"Stochastic PDE",5],
  ["junehuh","June Huh","1983",null,"Combinatorial algebraic geometry",5],
  ["figalli","Alessio Figalli","1984",null,"Optimal transport / PDE",5],
  ["duminilcopin","Hugo Duminil-Copin","1985",null,"Statistical mechanics",5],
  ["maynard","James Maynard","1987",null,"Analytic number theory",5],
  ["genocchi","Angelo Genocchi","1817","1889","Number theory / analysis",3],
  ["keyser","Cassius Keyser","1862","1947","Logic / philosophy of mathematics",3],
  ["steklov","Vladimir Steklov","1864","1926","Mathematical physics",3],
  ["gunther","Nikolai Günther","1871","1941","Mathematical physics / PDE",3],
  ["kasner","Edward Kasner","1878","1955","Differential geometry",3],
  ["denjoy","Arnaud Denjoy","1884","1974","Real analysis",3],
  ["vismirnov","Vladimir I. Smirnov","1887","1974","Analysis",3],
  ["wilder","Raymond Wilder","1896","1982","Topology",3],
  ["weinstein","Alexander Weinstein","1897","1979","Applied mathematics",3],
  ["tsen","Chiungtze Tsen","1898","1940","Algebra (Tsen's theorem)",3],
  ["libois","Paul Libois","1901","1990","Geometry",4],
  ["petersson","Hans Petersson","1902","1984","Modular forms",4],
  ["shoda","Kenjiro Shoda","1902","1977","Algebra",4],
  ["mahler","Kurt Mahler","1903","1988","Number theory (transcendence)",4],
  ["levitzki","Jacob Levitzki","1904","1956","Ring theory",4],
  ["whyburn","Gordon Whyburn","1904","1969","Topology",4],
  ["gricci","Giovanni Ricci","1904","1973","Analysis / number theory",4],
  ["borsuk","Karol Borsuk","1905","1982","Topology (Borsuk-Ulam)",4],
  ["sperner","Emanuel Sperner","1905","1980","Combinatorics / geometry",4],
  ["marczewski","Edward Marczewski","1907","1976","Measure theory / topology",4],
  ["frostman","Otto Frostman","1907","1977","Potential theory",4],
  ["naimark","Mark Naimark","1909","1978","Functional analysis",4],
  ["keldysh","Mstislav Keldysh","1911","1978","Applied mathematics",4],
  ["gallai","Tibor Gallai","1912","1992","Combinatorics",4],
  ["kyfan","Ky Fan","1914","2010","Functional analysis / fixed-point theory",4],
  ["choquet","Gustave Choquet","1915","2006","Functional analysis / potential theory",4],
  ["samelson","Hans Samelson","1916","2005","Topology / Lie groups",4],
  ["szmielew","Wanda Szmielew","1918","1976","Logic",4],
  ["samarskii","Alexander Samarskii","1919","2008","Numerical analysis",4],
  ["vilenkin","Naum Vilenkin","1920","1991","Special functions / representation theory",4],
  ["sikorski","Roman Sikorski","1920","1983","Logic / Boolean algebra",4],
  ["shirshov","Anatoly Shirshov","1921","1981","Nonassociative algebra",4],
  ["graev","Mark Graev","1922","2018","Representation theory",4],
  ["morawetz","Cathleen Morawetz","1923","2017","Partial differential equations",4],
  ["itulcea","Cassius Ionescu-Tulcea","1923",null,"Probability / functional analysis",4],
  ["boltyanski","Vladimir Boltyansky","1925","2019","Topology / optimal control",4],
  ["osserman","Robert Osserman","1926","2011","Differential geometry",4],
  ["nagata","Masayoshi Nagata","1927","2008","Commutative algebra",4],
  ["roquette","Peter Roquette","1927","2023","Arithmetic geometry",4],
  ["gamkrelidze","Revaz Gamkrelidze","1927",null,"Optimal control",4],
  ["omeara","O. Timothy O'Meara","1928","2018","Number theory (quadratic forms)",4],
  ["docarmo","Manfredo do Carmo","1928","2018","Differential geometry",4],
  ["nastold","Hans-Joachim Nastold","1929","2004","Algebraic geometry",5],
  ["kostrikin","Alexei Kostrikin","1929","2000","Algebra (Lie algebras)",5],
  ["wendroff","Burton Wendroff","1930","2024","Numerical analysis",5],
  ["solonnikov","Vsevolod Solonnikov","1933",null,"Partial differential equations",5],
  ["tikhomirov","Vladimir Tikhomirov","1934",null,"Approximation theory",5],
  ["watanabe","Shinzo Watanabe","1935",null,"Probability",5],
  ["maskit","Bernard Maskit","1935",null,"Complex analysis (Kleinian groups)",5],
  ["golod","Evgeny Golod","1935","2018","Algebra (Golod-Shafarevich)",5],
  ["kra","Irwin Kra","1937",null,"Complex analysis",5],
  ["glowinski","Roland Glowinski","1937","2022","Numerical analysis",5],
  ["hartshorne","Robin Hartshorne","1938",null,"Algebraic geometry",5],
  ["zehnder","Eduard Zehnder","1940",null,"Symplectic geometry / dynamics",5],
  ["dgross","David Gross","1941",null,"Theoretical physics",5],
  ["mherman","Michael Herman","1942","2000","Dynamical systems",5],
  ["parshin","Alexei Parshin","1942","2022","Arithmetic geometry",5],
  ["jpeckmann","Jean-Pierre Eckmann","1944",null,"Mathematical physics / dynamics",5],
  ["kawai","Takahiro Kawai","1945","2022","Algebraic analysis",5],
  ["delbaen","Freddy Delbaen","1946",null,"Mathematical finance / probability",5],
  ["lipton","Richard Lipton","1946",null,"Computational complexity",5],
  ["tartar","Luc Tartar","1946",null,"PDE (compensated compactness)",5],
  ["jantzen","Jens Carsten Jantzen","1948",null,"Representation theory",5],
  ["masser","David Masser","1948",null,"Number theory (transcendence)",5],
  ["kenig","Carlos Kenig","1953",null,"Harmonic analysis / PDE",5],
  ["makarov","Nikolai Makarov","1955",null,"Complex analysis",5],
  ["zannier","Umberto Zannier","1957",null,"Number theory",5],
  ["legall","Jean-François Le Gall","1959",null,"Probability",5],
  ["mustata","Mircea Mustață","1971",null,"Algebraic geometry",5],
  ["ellenberg","Jordan Ellenberg","1971",null,"Arithmetic geometry",5],
];

// links: [advisor, student, confidence]  conf: "doc" | "approx" | "mentor"
const L = [
  ["barrow","newton","doc"],["newton","cotes","doc"],
  ["leibniz","jbernoulli","approx"],["jbernoulli","johbernoulli","doc"],
  ["johbernoulli","euler","doc"],["johbernoulli","dbernoulli","doc"],
  ["euler","lagrange","approx"],["lagrange","fourier","approx"],
  ["lagrange","poisson","approx"],["laplace","poisson","approx"],
  ["lagrange","cauchy","approx"],
  ["kastner","pfaff","doc"],["pfaff","gauss","doc"],["gauss","gerling","doc"],
  ["gerling","plucker","doc"],["gauss","mobius","doc"],["gauss","bessel","approx"],
  ["gauss","dedekind","doc"],["gauss","riemann","doc"],
  ["poisson","dirichlet","approx"],["fourier","dirichlet","approx"],
  ["poisson","liouville","doc"],
  ["dirichlet","kronecker","doc"],["dirichlet","eisenstein","doc"],
  ["dirichlet","lipschitz","doc"],["lipschitz","klein","doc"],["plucker","klein","doc"],
  ["gudermann","weierstrass","doc"],
  ["weierstrass","frobenius","doc"],["weierstrass","schwarz","doc"],
  ["weierstrass","kovalevskaya","doc"],["weierstrass","killing","doc"],
  ["weierstrass","mittagleffler","doc"],["weierstrass","cantor","doc"],
  ["kummer","cantor","doc"],["kummer","schwarz","doc"],
  ["frobenius","schur","doc"],["schur","brauer","doc"],
  ["schwarz","fejer","doc"],["fejer","vonneumann","doc"],["fejer","erdos","doc"],
  ["kronecker","hensel","doc"],["gordan","enoether","doc"],
  ["klein","lindemann","doc"],["klein","hurwitz","doc"],["klein","bocher","doc"],
  ["klein","bieberbach","doc"],["klein","story","doc"],
  ["lindemann","hilbert","doc"],["lindemann","minkowski","doc"],["lindemann","sommerfeld","doc"],
  ["hilbert","courant","doc"],["hilbert","weyl","doc"],["hilbert","eschmidt","doc"],
  ["hilbert","hecke","doc"],["hilbert","steinhaus","doc"],
  ["courant","friedrichs","doc"],["courant","fjohn","doc"],["friedrichs","lax","doc"],
  ["steinhaus","banach","approx"],["banach","mazur","doc"],
  ["story","lefschetz","doc"],["lefschetz","tucker","doc"],["lefschetz","steenrod","doc"],
  ["tucker","nash","doc"],
  ["hermite","poincare","doc"],["darboux","picard","doc"],["picard","hadamard","doc"],
  ["hadamard","frechet","doc"],["hadamard","levy","doc"],["levy","mandelbrot","doc"],
  ["darboux","borel","doc"],["darboux","ecartan","approx"],
  ["chebyshev","markov","doc"],["chebyshev","lyapunov","doc"],
  ["egorov","luzin","doc"],["luzin","kolmogorov","doc"],["luzin","paleksandrov","doc"],
  ["kolmogorov","arnold","doc"],["kolmogorov","sinai","doc"],["kolmogorov","gelfand","doc"],
  ["emoore","veblen","doc"],["veblen","church","doc"],["church","turing","doc"],
  ["church","kleene","doc"],
  ["hodge","atiyah","doc"],["atiyah","donaldson","doc"],
  ["montel","hcartan","doc"],["hcartan","serre","doc"],
  ["valiron","lschwartz","doc"],["lschwartz","grothendieck","doc"],
  ["littlewood","davenport","doc"],["davenport","baker","doc"],["baker","coates","doc"],
  ["coates","wiles","doc"],["wiles","bhargava","doc"],
  ["hardy","titchmarsh","doc"],["hardy","ramanujan","mentor"],
  ["zygmund","stein","doc"],["stein","tao","doc"],["stein","fefferman","doc"],
  ["browder","sullivan","doc"],["sullivan","mcmullen","doc"],["mcmullen","mirzakhani","doc"],
  ["hahn","godel","doc"],
  ["markov","voronoy","doc"],["voronoy","sierpinski","doc"],["voronoy","delaunay","approx"],
  ["delaunay","adaleksandrov","doc"],["delaunay","shafarevich","doc"],
  ["adaleksandrov","burago","doc"],["adaleksandrov","perelman","doc"],["burago","perelman","doc"],
  ["borel","montel","doc"],["borel","lebesgue","doc"],
  ["frobenius","landau","doc"],["landau","siegel","doc"],["landau","bernays","doc"],
  ["bernays","maclane","doc"],["weyl","maclane","doc"],
  ["montel","dieudonne","doc"],["dieudonne","grothendieck","doc"],
  ["hadamard","weil","doc"],["picard","weil","doc"],
  ["hensel","hasse","doc"],["artin","tate","doc"],
  ["zygmund","cohen","doc"],["davenport","conway","doc"],
  ["grothendieck","deligne","doc"],["luzin","urysohn","doc"],
  ["poisson","chasles","doc"],["chasles","darboux","doc"],["chasles","hanewton","doc"],["hanewton","emoore","doc"],
  ["lefschetz","fox","doc"],["fox","milnor","doc"],["fox","bmazur","doc"],
  ["artin","lang","doc"],["artin","zorn","doc"],["artin","dwork","doc"],
  ["hilbert","zermelo","doc"],["hilbert","dehn","doc"],["hilbert","ackermann","doc"],
  ["hilbert","takagi","doc"],["hilbert","haar","doc"],["hilbert","curry","doc"],
  ["enoether","witt","doc"],["enoether","deuring","doc"],["enoether","vanderwaerden","mentor"],
  ["hasse","arf","doc"],["hasse","teichmuller","doc"],
  ["kolmogorov","dynkin","doc"],["kolmogorov","gnedenko","doc"],["kolmogorov","martinlof","doc"],
  ["kolmogorov","leolevin","doc"],["kolmogorov","rokhlin","doc"],
  ["gelfand","kirillov","doc"],["gelfand","jbernstein","doc"],["gelfand","szemeredi","doc"],
  ["luzin","khinchin","doc"],["luzin","lavrentyev","doc"],["luzin","pnovikov","doc"],["luzin","schnirelmann","doc"],
  ["khinchin","gelfond","doc"],
  ["tarski","jrobinson","doc"],["tarski","mostowski","doc"],
  ["church","rabin","doc"],["church","dscott","doc"],["church","mdavis","doc"],
  ["blaschke","chern","doc"],["ecartan","chern","mentor"],["chern","yau","doc"],["chern","simons","doc"],
  ["ecartan","ehresmann","doc"],["atiyah","hitchin","doc"],["rokhlin","gromov","doc"],
  ["paleksandrov","pontryagin","doc"],["zygmund","calderon","doc"],["sinai","margulis","doc"],
  ["pontryagin","postnikov","doc"],["postnikov","snovikov","doc"],
  ["gelfond","shidlovskii","doc"],["shidlovskii","nesterenko","doc"],["nesterenko","zudilin","doc"],
  ["emoore","gbirkhoff","doc"],["emoore","dickson","doc"],["veblen","rlmoore","doc"],
  ["gbirkhoff","morse","doc"],["gbirkhoff","mstone","doc"],["gbirkhoff","whitney","doc"],
  ["veblen","jwalexander","doc"],["veblen","jhcwhitehead","doc"],["veblen","hotelling","doc"],
  ["rlmoore","bing","doc"],["rlmoore","merudin","doc"],
  ["cayley","hfbaker","doc"],["hfbaker","coxeter","doc"],["hfbaker","mordell","doc"],
  ["takagi","iyanaga","doc"],["iyanaga","kodaira","doc"],["iyanaga","ito","doc"],
  ["iyanaga","kiwasawa","doc"],["iyanaga","msato","doc"],["iyanaga","yoneda","doc"],
  ["hcartan","thom","doc"],["hcartan","douady","doc"],["hcartan","cartier","doc"],
  ["tate","ribet","doc"],["tate","bgross","doc"],["tate","silverman","doc"],["ribet","poonen","doc"],
  ["bott","smale","doc"],["smale","hirsch","doc"],["hirsch","thurston","doc"],["smale","palis","doc"],
  ["gelfand","kazhdan","doc"],["pontryagin","anosov","doc"],
  ["hermite","stieltjes","approx"],["weierstrass","runge","doc"],["poincare","bachelier","doc"],
  ["klein","gcyoung","doc"],["fejer","polya","doc"],["fejer","szego","doc"],
  ["fejer","trado","doc"],["fejer","mriesz","doc"],
  ["arnold","givental","doc"],["atiyah","segal","doc"],["milnor","spivak","doc"],["milnor","mather","doc"],
  ["picard","julia","doc"],["julia","dixmier","doc"],["dixmier","connes","doc"],
  ["minkowski","caratheodory","doc"],["lefschetz","bellman","doc"],["mstone","mackey","doc"],
  ["gbirkhoff","walsh","doc"],["walsh","doob","doc"],["doob","halmos","doc"],
  ["maclane","kaplansky","doc"],["atiyah","kirwan","doc"],["fejer","turan","doc"],
  ["kolmogorov","prokhorov","doc"],["kolmogorov","shiryaev","doc"],["arnold","khovanskii","doc"],
  ["browder","freedman","doc"],["fox","stallings","doc"],
  ["ehresmann","haefliger","doc"],["haefliger","vjones","doc"],["lindelof","ahlfors","doc"],
  ["sierpinski","mazurkiewicz","doc"],["mazurkiewicz","kuratowski","doc"],
  ["kuratowski","ulam","doc"],["kuratowski","eilenberg","doc"],["kuratowski","mostowski","doc"],
  ["klein","vondyck","doc"],["caratheodory","rademacher","doc"],["eschmidt","hopf","doc"],
  ["hopf","eckmann","doc"],["gbirkhoff","koopman","doc"],["gbirkhoff","morrey","doc"],
  ["courant","lewy","doc"],["dickson","aalbert","doc"],["zygmund","marcinkiewicz","doc"],
  ["steinhaus","kac","doc"],["church","henkin","doc"],["mordell","cassels","doc"],
  ["mstone","kadison","doc"],["tarski","feferman","doc"],["gelfand","berezin","doc"],
  ["grothendieck","raynaud","doc"],["bott","quillen","doc"],["tate","milne","doc"],
  ["smale","shub","doc"],["tate","pomerance","doc"],["atiyah","lusztig","doc"],
  ["arnold","varchenko","doc"],["wiles","rubin","doc"],["wiles","rtaylor","doc"],
  ["thurston","farb","doc"],
  ["weierstrass","stickelberger","doc"],["picard","painleve","doc"],["klein","furtwangler","doc"],
  ["painleve","fatou","doc"],["hilbert","hellinger","doc"],["furtwangler","grobner","doc"],
  ["courant","rellich","doc"],["rellich","moser","doc"],["schur","rado","doc"],
  ["schur","bhneumann","doc"],["artin","zassenhaus","doc"],["church","rosser","doc"],
  ["church","kochen","doc"],["tarski","vaught","doc"],["tarski","keisler","doc"],
  ["tarski","montague","doc"],["kaplansky","hbass","doc"],["grothendieck","verdier","doc"],
  ["grothendieck","illusie","doc"],["sinai","katok","doc"],["smale","bowen","doc"],
  ["smale","guckenheimer","doc"],["thurston","goldman","doc"],["kolmogorov","dobrushin","doc"],
  ["levy","loeve","doc"],
  ["darboux","goursat","doc"],["hermite","pade","doc"],["gbirkhoff","widder","doc"],
  ["enoether","ghermann","doc"],["courant","feller","doc"],["enoether","fitting","doc"],
  ["julia","chevalley","doc"],["hcartan","koszul","doc"],["hcartan","godement","doc"],
  ["eilenberg","kan","doc"],["zygmund","gweiss","doc"],["shafarevich","manin","doc"],
  ["grothendieck","demazure","doc"],["snovikov","dubrovin","doc"],["milnor","siebenmann","doc"],
  ["smale","kopell","doc"],["arnold","ilyashenko","doc"],["maclane","eisenbud","doc"],
  ["smale","devaney","doc"],["snovikov","kasparov","doc"],["gelfand","zelevinsky","doc"],
  ["manin","drinfeld","doc"],["manin","beilinson","doc"],["gelfand","ginzburg","doc"],
  ["thurston","minsky","doc"],
  ["hecke","behnke","doc"],["behnke","hirzebruch","doc"],["behnke","grauert","doc"],
  ["behnke","kstein","doc"],["behnke","remmert","doc"],["hirzebruch","zagier","doc"],
  ["hirzebruch","brieskorn","doc"],["rabin","shelah","doc"],["turing","gandy","doc"],
  ["lefschetz","mccarthy","doc"],["tucker","marvminsky","doc"],["tucker","shapley","doc"],
  ["manin","kolyvagin","doc"],["manin","kapranov","doc"],["manin","berkovich","doc"],
  ["manin","cherednik","doc"],["snovikov","bogomolov","doc"],["arnold","vassiliev","doc"],
  ["sinai","bunimovich","doc"],["gelfand","dfuchs","doc"],["grothendieck","berthelot","doc"],
  ["zariski","mumford","doc"],["zariski","hironaka","doc"],["zariski","michartin","doc"],
  ["hilbert","fbernstein","doc"],["hahn","menger","doc"],["menger","wald","doc"],
  ["neyman","dantzig","doc"],["lefschetz","tukey","doc"],["church","smullyan","doc"],
  ["maclane","jthompson","doc"],["hirzebruch","waldhausen","doc"],["hirzebruch","kreck","doc"],
  ["snovikov","buchstaber","doc"],["snovikov","zorich","doc"],["bott","macpherson","doc"],
  ["palis","demelo","doc"],["demelo","avila","doc"],["tate","kottwitz","doc"],
  ["manin","shokurov","doc"],["shokurov","birkar","doc"],["cohen","sarnak","doc"],
  ["sarnak","venkatesh","doc"],["kazhdan","voevodsky","doc"],["kirillov","okounkov","doc"],
  ["deligne","rapoport","doc"],["rapoport","scholze","doc"],["thurston","calegari","doc"],
  ["eschmidt","bochner","doc"],["bochner","furstenberg","doc"],["bochner","calabi","doc"],
  ["rademacher","estermann","doc"],["estermann","roth","doc"],["mriesz","hormander","doc"],
  ["gleason","palais","doc"],["palais","uhlenbeck","doc"],["conway","borcherds","doc"],
  ["erdos","bollobas","doc"],["bollobas","gowers","doc"],["zagier","kontsevich","doc"],
  ["illusie","laumon","doc"],["laumon","lafforgue","doc"],["laumon","ngo","doc"],
  ["manin","tsygan","doc"],["gelfand","goncharov","doc"],["gelfand","minlos","doc"],
  ["margulis","heeoh","doc"],["connes","skandalis","doc"],["gromov","pansu","doc"],
  ["eilenberg","lawvere","doc"],["tate","lubin","doc"],["sinai","pesin","doc"],
  ["zagier","viazovska","doc"],["zagier","oesterle","doc"],["bochner","cheeger","doc"],
  ["bochner","helgason","doc"],["bochner","karlin","doc"],["bochner","askey","doc"],
  ["bochner","veech","doc"],["bochner","scarf","doc"],["bochner","knapp","doc"],
  ["donaldson","seidel","doc"],["doob","blackwell","doc"],["morse","robbins","doc"],
  ["tucker","gale","doc"],["fox","kuhn","doc"],["lie","blichfeldt","doc"],
  ["rokhlin","eliashberg","doc"],["furstenberg","bergelson","doc"],["dehn","magnus","doc"],
  ["dehn","moufang","doc"],["hecke","reidemeister","doc"],["thurston","rschwartz","doc"],
  ["tarski","chang","doc"],["church","rogers","doc"],
  ["thue","skolem","doc"],["skolem","ore","doc"],["ore","marshallhall","doc"],
  ["ore","hopper","doc"],["marshallhall","knuth","doc"],["langlands","arthur","doc"],
  ["beurling","carleson","doc"],["mriesz","cramer","doc"],["brauer","feit","doc"],
  ["kac","widom","doc"],["gowers","green","doc"],["sarnak","soundararajan","doc"],
  ["bochner","hunt","doc"],["bochner","gunning","doc"],["steenrod","johnmoore","doc"],
  ["steenrod","gwhitehead","doc"],["tate","tunnell","doc"],["maclane","nerode","doc"],
  ["tarski","jonsson","doc"],["stein","sogge","doc"],
  ["weierstrass","konigsberger","doc"],["konigsberger","pick","doc"],["pick","loewner","doc"],
  ["loewner","bers","doc"],["egorov","petrovsky","doc"],["petrovsky","ladyzhenskaya","doc"],
  ["petrovsky","oleinik","doc"],["furtwangler","taussky","doc"],["maclane","solovay","doc"],
  ["solovay","woodin","doc"],["bochner","loomis","doc"],["tate","lichtenbaum","doc"],
  ["kolmogorov","uspensky","doc"],["hormander","sjostrand","doc"],["cramer","wold","doc"],
  ["knuth","sedgewick","doc"],["wiener","levinson","doc"],["fisher","crrao","doc"],
  ["vonneumann","halperin","doc"],
  ["betti","dini","doc"],["dini","bianchi","doc"],["dini","ricci","doc"],
  ["ricci","levicivita","doc"],["dini","fubini","doc"],["schwarz","koebe","doc"],
  ["hilbert","blumenthal","doc"],["mittagleffler","fredholm","doc"],["mittagleffler","koch","doc"],
  ["mittagleffler","phragmen","doc"],["mittagleffler","bendixson","doc"],["bernays","gentzen","doc"],
  ["landau","ostrowski","doc"],["hensel","fraenkel","doc"],
  ["fejer","rpeter","doc"],["friesz","renyi","doc"],["ladyzhenskaya","uraltseva","doc"],
  ["petrovsky","landis","doc"],["kpearson","epearson","doc"],["kpearson","gosset","mentor"],
  ["kpearson","yule","mentor"],["mriesz","garding","doc"],
  ["weierstrass","schottky","doc"],["klein","fricke","doc"],["frobenius","remak","doc"],
  ["frobenius","knopp","doc"],["hopf","stiefel","doc"],["caratheodory","finsler","doc"],
  ["bieberbach","fenchel","doc"],["hadamard","mandelbrojt","doc"],["picard","sbernstein","doc"],
  ["steinhaus","schauder","doc"],["schwarz","lichtenstein","doc"],["weierstrass","kneser","doc"],
  ["luzin","suslin","doc"],["luzin","menshov","doc"],["luzin","lyusternik","doc"],
  ["luzin","bari","doc"],["paleksandrov","tikhonov","doc"],["kolmogorov","maltsev","doc"],
  ["chebyshev","grave","doc"],["grave","chebotaryov","doc"],["hardy","cartwright","doc"],
  ["littlewood","paley","doc"],["littlewood","spencer","doc"],["courant","keller","doc"],
  ["church","kemeny","doc"],["hotelling","arrow","doc"],["rlmoore","rudin","doc"],
  ["levy","doeblin","doc"],["davenport","birch","doc"],["davenport","swinnertondyer","doc"],
  ["mriesz","hille","doc"],["hille","isegal","doc"],["isegal","singer","doc"],
  ["isegal","nelson","doc"],["halmos","bishop","doc"],["hfbaker","jatodd","doc"],
  ["lindelof","nevanlinna","doc"],["lie","scheffers","doc"],["takagi","nakayama","doc"],
  ["msato","kashiwara","doc"],["spencer","griffiths","doc"],["neyman","lehmann","doc"],
  ["atiyah","kronheimer","doc"],["maclane","lyndon","doc"],["steenrod","massey","doc"],
  ["morse","hedlund","doc"],["lschwartz","jllions","doc"],["lschwartz","malgrange","doc"],
  ["jllions","pllions","doc"],["thurston","gabai","doc"],["betti","volterra","doc"],
  ["dini","vitali","doc"],["bianchi","picone","doc"],["picone","degiorgi","doc"],
  ["picone","caccioppoli","doc"],["wedderburn","jacobson","doc"],["picard","villat","doc"],
  ["villat","leray","doc"],["leray","armandborel","doc"],["mazurkiewicz","saks","doc"],
  ["schur","alfredbrauer","doc"],["eschmidt","ehopf","doc"],["hilbert","schutte","doc"],
  ["jhcwhitehead","higman","doc"],["jhcwhitehead","wall","doc"],["zariski","gorenstein","doc"],
  ["hilbert","hamel","doc"],["hamel","vonmises","doc"],["vonmises","bergman","doc"],
  ["korteweg","brouwer","doc"],["brouwer","freudenthal","doc"],
  ["pllions","villani","doc"],["degiorgi","ambrosio","doc"],["ambrosio","figalli","doc"],
  ["hopf","stoker","doc"],["stoker","nirenberg","doc"],["baker","heathbrown","doc"],
  ["heathbrown","maynard","doc"],["crrao","varadhan","doc"],["smirnov","duminilcopin","doc"],
  ["genocchi","peano","doc"],["libois","tits","doc"],["gricci","bombieri","doc"],
  ["nastold","faltings","doc"],["gunther","sobolev","doc"],["keyser","post","doc"],
  ["nagata","mori","doc"],["delbaen","bourgain","doc"],["mherman","yoccoz","doc"],
  ["legall","werner","doc"],["jpeckmann","hairer","doc"],["makarov","smirnov","doc"],
  ["shirshov","zelmanov","doc"],["kasner","jessedouglas","doc"],["gallai","lovasz","doc"],
  ["lipton","wigderson","doc"],["dgross","witten","doc"],["eisenbud","mustata","doc"],
  ["mustata","junehuh","doc"],["gelfand","naimark","doc"],["gelfand","graev","doc"],
  ["gelfand","vilenkin","doc"],["kolmogorov","tikhomirov","doc"],["tikhonov","samarskii","doc"],
  ["pontryagin","gamkrelidze","doc"],["pontryagin","boltyanski","doc"],["lyapunov","steklov","doc"],
  ["steklov","vismirnov","doc"],["shafarevich","kostrikin","doc"],["shafarevich","parshin","doc"],
  ["shafarevich","golod","doc"],["lavrentyev","keldysh","doc"],["ladyzhenskaya","solonnikov","doc"],
  ["hecke","petersson","doc"],["hasse","roquette","doc"],["siegel","mahler","doc"],
  ["blaschke","sperner","doc"],["tits","jantzen","doc"],["tarski","szmielew","doc"],
  ["sierpinski","marczewski","doc"],["kuratowski","sikorski","doc"],["mazurkiewicz","borsuk","doc"],
  ["jllions","tartar","doc"],["jllions","glowinski","doc"],["borel","denjoy","doc"],
  ["denjoy","choquet","doc"],["frechet","kyfan","doc"],["bombieri","zannier","doc"],
  ["takagi","shoda","doc"],["msato","kawai","doc"],["ito","watanabe","doc"],
  ["rlmoore","whyburn","doc"],["rlmoore","wilder","doc"],["weyl","weinstein","doc"],
  ["friedrichs","morawetz","doc"],["calderon","kenig","doc"],["artin","omeara","doc"],
  ["ahlfors","osserman","doc"],["bers","maskit","doc"],["bers","kra","doc"],
  ["zariski","hartshorne","doc"],["bmazur","ellenberg","doc"],["lax","wendroff","doc"],
  ["hopf","samelson","doc"],["enoether","levitzki","doc"],["enoether","tsen","doc"],
  ["baker","masser","doc"],["chern","docarmo","doc"],["mriesz","frostman","doc"],
  ["moser","zehnder","doc"],["hille","itulcea","doc"],["itulcea","langlands","doc"],
];

// ---- BUILD GRAPH -------------------------------------------------------
const idset = new Set(N.map(d=>d[0]));
const nodes = N.map(d=>({id:d[0],name:d[1],born:d[2],died:d[3],field:d[4],era:d[5],out:0,deg:0}));
const links = L.filter(e=>idset.has(e[0])&&idset.has(e[1]))
               .map(e=>({source:e[0],target:e[1],conf:e[2]}));
const byId = Object.fromEntries(nodes.map(n=>[n.id,n]));
links.forEach(l=>{byId[l.source].out++; byId[l.source].deg++; byId[l.target].deg++;});
const connected = new Set();
links.forEach(l=>{connected.add(l.source);connected.add(l.target);});
nodes.forEach(n=>n.standalone=!connected.has(n.id));

// parse birth year to a number (BC -> negative) for the timeline layout
function parseYear(s){
  if(!s) return null;
  const m=String(s).match(/\d+/); if(!m) return null;
  return /BC/i.test(s)? -(+m[0]) : +m[0];
}
nodes.forEach(n=>n.by=parseYear(n.born));
nodes.forEach(n=>{n.msc=mscCode(n.field); n.fcat=MSCG[n.msc]||"found";});
nodes.forEach(n=>n.country=CC[n.id]||"ot");

const svg = d3.select("#svg");
const stage = document.getElementById("stage");
let W = stage.clientWidth, H = stage.clientHeight;
svg.attr("viewBox",[0,0,W,H]);

const defs = svg.append("defs");
["doc","approx","mentor"].forEach(c=>{
  defs.append("marker").attr("id","arw-"+c).attr("viewBox","0 -5 10 10")
    .attr("refX",20).attr("refY",0).attr("markerWidth",6).attr("markerHeight",6)
    .attr("orient","auto").append("path").attr("d","M0,-4L9,0L0,4")
    .attr("fill","#5b4d39").attr("opacity",c==="doc"?.7:.5);
});

const g = svg.append("g");
const axisG = g.append("g").attr("id","tl-axis");
const linkSel = g.append("g").selectAll("path").data(links).join("path")
  .attr("class",d=>"link "+(d.conf==="approx"?"approx":d.conf==="mentor"?"mentor":""))
  .attr("stroke-width",1.3)
  .attr("marker-end",d=>`url(#arw-${d.conf})`);

const nodeSel = g.append("g").selectAll("g").data(nodes).join("g")
  .attr("class",d=>"node"+(d.standalone?" standalone":""))
  .call(d3.drag().on("start",dstart).on("drag",dragged).on("end",dend));

nodeSel.append("circle")
  .attr("r",d=>4.2+Math.sqrt(d.out)*2.4 + (d.deg?1.2:0))
  .attr("fill",circleFill)
  .attr("stroke",circleStroke)
  .attr("stroke-width",d=>d.standalone?2.4:1.4);
nodeSel.append("text")
  .attr("x",d=>6+Math.sqrt(d.out)*2.4).attr("y",3.5)
  .text(d=>d.name);

// tooltip
const tip = d3.select("#tip");
const eraName = k => (ERAS.find(e=>e.k===k)||{}).name || "—";
const fieldName = k => (FIELDS.find(f=>f.k===k)||{}).name || "—";
const countryName = k => (COUNTRIES.find(c=>c.k===k)||{}).name || "—";
function relatives(d){
  const adv = links.filter(l=>(l.target.id||l.target)===d.id).map(l=>byId[l.source.id||l.source].name);
  const stu = links.filter(l=>(l.source.id||l.source)===d.id).map(l=>byId[l.target.id||l.target].name);
  return {adv,stu};
}
nodeSel.on("mousemove",(ev,d)=>{
  const {adv,stu}=relatives(d);
  tip.style("opacity",1)
     .style("left",(ev.offsetX+16)+"px").style("top",(ev.offsetY+12)+"px")
     .html(`<b>${d.name}</b><br><span class="meta">${d.born}–${d.died??""} · ${d.field} · ${countryName(d.country)}</span>`
       + (adv.length?`<br><br><b style="font-size:11px">Advisor:</b> ${adv.join(", ")}`:"")
       + (stu.length?`<br><b style="font-size:11px">Students shown:</b> ${stu.join(", ")}`:"")
       + (d.standalone?`<br><br><span class="meta">No advisor link in this dataset.</span>`:"")
       + `<br><br><span class="meta" style="font-size:10px">click for details</span>`);
}).on("mouseleave",()=>tip.style("opacity",0))
  .on("click",(ev,d)=>{ev.stopPropagation();focusNode(d.id);showCard(d);});
svg.on("click",clearFocus);

// ---- DETAIL CARD + COPY ------------------------------------------------
const card = d3.select("#card");
function cardText(d,adv,stu){
  const life = d.died?`${d.born}–${d.died}`:`b. ${d.born}`;
  return [
    d.name, life,
    `Field: ${d.field}  ·  MSC ${d.msc} ${MSC[d.msc]||""} (${fieldName(d.fcat)})`,
    `Country: ${countryName(d.country)}`,
    `Era: ${eraName(d.era)}`,
    `Advisor(s) in graph: ${adv.length?adv.join(", "):"none"}`,
    `Students shown (${stu.length}): ${stu.length?stu.join(", "):"none"}`
  ].join("\n");
}
function fallbackCopy(txt,done){
  const ta=document.createElement("textarea");ta.value=txt;
  ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();
  try{document.execCommand("copy");done();}catch(e){}
  document.body.removeChild(ta);
}
function copyText(txt,btn,okLabel){
  const orig=btn.textContent, done=()=>{btn.textContent=okLabel||"Copied \u2713";setTimeout(()=>btn.textContent=orig,1200);};
  if(navigator.clipboard&&navigator.clipboard.writeText)
    navigator.clipboard.writeText(txt).then(done).catch(()=>fallbackCopy(txt,done));
  else fallbackCopy(txt,done);
}
function showCard(d){
  const {adv,stu}=relatives(d);
  const life = d.died?`${d.born} \u2013 ${d.died}`:`b. ${d.born}`;
  card.style("display","block").html(
    `<span class="x">\u00d7</span>`+
    `<h3 class="nm" title="Click to copy name">${d.name} <span class="cpy">\u29c9</span></h3>`+
    `<div class="meta">${life}</div>`+
    `<div class="row"><span class="lbl">Field</span><br>${d.field} <span class="meta">— MSC ${d.msc} · ${MSC[d.msc]||"—"}</span></div>`+
    `<div class="row"><span class="lbl">Country</span> ${countryName(d.country)} &nbsp;·&nbsp; <span class="lbl">Era</span> ${eraName(d.era)}</div>`+
    `<div class="row"><span class="lbl">Advisor${adv.length>1?"s":""} in graph</span><br>${adv.length?adv.join(", "):'<span class="meta">none — outside the documented lineage here</span>'}</div>`+
    `<div class="row"><span class="lbl">Students shown (${stu.length})</span><br>${stu.length?stu.join(", "):'<span class="meta">none in this dataset</span>'}</div>`+
    `<div class="acts"><button id="copyNode">Copy details</button></div>`
  );
  card.select(".x").on("click",()=>{card.style("display","none");clearFocus();});
  card.select("h3.nm").on("click",function(){ copyText(d.name, card.select(".cpy").node(), "copied \u2713"); });
  card.select("#copyNode").on("click",function(){ copyText(cardText(d,adv,stu),this); });
}

// ---- SIMULATION --------------------------------------------------------
const sim = d3.forceSimulation(nodes)
  .force("link",d3.forceLink(links).id(d=>d.id).distance(d=>d.conf==="doc"?56:70).strength(.55))
  .force("charge",d3.forceManyBody().strength(-240))
  .force("center",d3.forceCenter(W/2,H/2))
  .force("collide",d3.forceCollide().radius(d=>14+Math.sqrt(d.out)*2.4))
  .force("x",d3.forceX(W/2).strength(.04))
  .force("y",d3.forceY(H/2).strength(.05))
  .on("tick",ticked);

function ticked(){
  linkSel.attr("d",d=>{
    const dx=d.target.x-d.source.x, dy=d.target.y-d.source.y;
    const dr=Math.hypot(dx,dy)*2.4;
    return `M${d.source.x},${d.source.y}A${dr},${dr} 0 0,1 ${d.target.x},${d.target.y}`;
  });
  nodeSel.attr("transform",d=>`translate(${d.x},${d.y})`);
}
function dstart(ev,d){if(!ev.active)sim.alphaTarget(.3).restart();d.fx=d.x;d.fy=d.y;}
function dragged(ev,d){d.fx=ev.x;d.fy=ev.y;}
function dend(ev,d){if(!ev.active)sim.alphaTarget(0);d.fx=null;d.fy=(mode==="timeline")?yScale(d.by??1990):null;}

// ---- ZOOM --------------------------------------------------------------
let zoomK=1;
const zoom = d3.zoom().scaleExtent([.3,5]).on("zoom",ev=>{
  g.attr("transform",ev.transform); zoomK=ev.transform.k; updateLabels();
});
svg.call(zoom);
document.getElementById("reset").onclick=()=>{
  svg.transition().duration(500).call(zoom.transform,d3.zoomIdentity);
  clearFocus(); setMode("organic");
  active.clear(); ERAS.forEach(e=>active.add(e.k));
  activeF.clear(); FIELDS.forEach(f=>activeF.add(f.k));
  activeC.clear(); COUNTRIES.forEach(c=>activeC.add(c.k));
  d3.selectAll("#eras .chip,#fields .chip,#countries .chip").classed("off",false);
  setColorMode("era"); sim.alpha(.5).restart();
};

// ---- LAYOUT MODES ------------------------------------------------------
let mode="organic";
const TPAD=58, BPAD=34;
let yScale=d3.scaleLinear().domain([1600,1990]).range([TPAD,H-BPAD]).clamp(true);
function drawAxis(){
  axisG.selectAll("*").remove();
  if(mode!=="timeline") return;
  const x0=-3000, x1=W+3000;
  for(let yr=1650; yr<=1950; yr+=50){
    const yy=yScale(yr);
    axisG.append("line").attr("x1",x0).attr("x2",x1).attr("y1",yy).attr("y2",yy);
    axisG.append("text").attr("x",16).attr("y",yy-4).text(yr);
  }
  axisG.append("text").attr("x",16).attr("y",TPAD-16)
    .text("← earlier · advisors above students · later →").style("font-size","11px");
}
// field-cluster layout: arrange the 9 field buckets in a 3-column grid
function fieldCenter(k){
  const i=Math.max(0,FIELDS.findIndex(f=>f.k===k));
  const cols=3, rows=Math.ceil(FIELDS.length/cols);
  const col=i%cols, row=Math.floor(i/cols);
  return {x:(W/(cols+1))*(col+1), y:(H/(rows+1))*(row+1)};
}
function drawFieldRegions(){
  axisG.selectAll("*").remove();
  FIELDS.forEach(f=>{
    const c=fieldCenter(f.k);
    axisG.append("text").attr("x",c.x).attr("y",c.y-H/8).attr("text-anchor","middle")
      .style("font-family","Fraunces").style("font-weight","600").style("font-size","13px")
      .style("fill",f.c).style("opacity",.85).text(f.name);
  });
}
function countryCenter(k){
  const i=Math.max(0,COUNTRIES.findIndex(c=>c.k===k));
  const cols=4, rows=Math.ceil(COUNTRIES.length/cols);
  const col=i%cols, row=Math.floor(i/cols);
  return {x:(W/(cols+1))*(col+1), y:(H/(rows+1))*(row+1)};
}
function drawCountryRegions(){
  axisG.selectAll("*").remove();
  COUNTRIES.forEach(c=>{
    const p=countryCenter(c.k);
    axisG.append("text").attr("x",p.x).attr("y",p.y-H/10).attr("text-anchor","middle")
      .style("font-family","Fraunces").style("font-weight","600").style("font-size","13px")
      .style("fill",c.c).style("opacity",.85).text(c.name);
  });
}
function setMode(m){
  mode=m;
  d3.selectAll(".chip.lay").classed("sel",function(){return this.dataset.mode===m;});
  if(m==="timeline"){
    nodes.forEach(n=>n.fy=yScale(n.by??1990));
    sim.force("center",null).force("y",null)
       .force("charge",d3.forceManyBody().strength(-110))
       .force("x",d3.forceX(W/2).strength(.05));
    sim.force("link").strength(.55);
    drawAxis();
  }else if(m==="field"){
    nodes.forEach(n=>n.fy=null);
    sim.force("center",null)
       .force("charge",d3.forceManyBody().strength(-55))
       .force("x",d3.forceX(d=>fieldCenter(d.fcat).x).strength(.28))
       .force("y",d3.forceY(d=>fieldCenter(d.fcat).y).strength(.28));
    sim.force("link").strength(.12); // loosen edges so field clusters hold but links still span them
    drawFieldRegions();
  }else if(m==="country"){
    nodes.forEach(n=>n.fy=null);
    sim.force("center",null)
       .force("charge",d3.forceManyBody().strength(-50))
       .force("x",d3.forceX(d=>countryCenter(d.country).x).strength(.3))
       .force("y",d3.forceY(d=>countryCenter(d.country).y).strength(.3));
    sim.force("link").strength(.1); // loosen edges so country clusters hold but links still span them
    drawCountryRegions();
  }else{
    nodes.forEach(n=>n.fy=null);
    sim.force("center",d3.forceCenter(W/2,H/2))
       .force("y",d3.forceY(H/2).strength(.05))
       .force("charge",d3.forceManyBody().strength(-240))
       .force("x",d3.forceX(W/2).strength(.04));
    sim.force("link").strength(.55);
    axisG.selectAll("*").remove();
  }
  sim.alpha(.7).restart(); updateLabels();
}
d3.selectAll(".chip.lay").on("click",function(){ setMode(this.dataset.mode); });

// ---- LABEL DECLUTTER ---------------------------------------------------
function updateLabels(){
  const solo = active.size===1;
  nodeSel.select("text").style("display",d=>{
    if(d._lit) return null;                 // focused neighbourhood
    if(d.out>=2 || d.deg>=4) return null;   // structural hubs always labelled
    if(zoomK>=1.8 || solo) return null;     // zoomed in, or a single era shown
    return "none";
  });
}

// ---- FOCUS / HIGHLIGHT -------------------------------------------------
const neigh = {}; nodes.forEach(n=>neigh[n.id]=new Set([n.id]));
links.forEach(l=>{neigh[l.source.id||l.source].add(l.target.id||l.target);
                  neigh[l.target.id||l.target].add(l.source.id||l.source);});
function focusNode(id){
  const keep=neigh[id];
  nodes.forEach(n=>n._lit=keep.has(n.id));
  nodeSel.classed("dim",d=>!keep.has(d.id)).classed("lit",d=>d.id===id);
  linkSel.classed("dim",l=>!(keep.has(l.source.id)&&keep.has(l.target.id)));
  updateLabels();
}
function clearFocus(){
  nodes.forEach(n=>n._lit=false);
  nodeSel.classed("dim",false).classed("lit",false);linkSel.classed("dim",false);
  d3.select("#card").style("display","none");
  updateLabels();
}

// ---- SEARCH ------------------------------------------------------------
const inp=document.getElementById("search");
inp.addEventListener("input",()=>{
  const q=inp.value.trim().toLowerCase();
  if(!q){clearFocus();return;}
  const hit=nodes.find(n=>n.name.toLowerCase().includes(q));
  if(hit){focusNode(hit.id);
    const t=d3.zoomTransform(svg.node());
    svg.transition().duration(450).call(zoom.transform,
      d3.zoomIdentity.translate(W/2-hit.x*1.4,H/2-hit.y*1.4).scale(1.4));
  }
});

// ---- ERA FILTER --------------------------------------------------------
const active=new Set(ERAS.map(e=>e.k));
const eras=d3.select("#eras");
ERAS.forEach(e=>{
  const chip=eras.append("span").attr("class","chip").attr("data-k",e.k)
    .on("click",function(){
      const k=+this.dataset.k;
      if(active.has(k))active.delete(k);else active.add(k);
      d3.select(this).classed("off",!active.has(k));
      applyFilter();
    });
  chip.append("span").attr("class","dot").style("background",e.c);
  chip.append("span").text(e.name);
});
function applyFilter(){
  const vis=d=> colorMode==="field" ? activeF.has(d.fcat)
            : colorMode==="country" ? activeC.has(d.country)
            : active.has(d.era);
  nodeSel.style("display",d=>vis(d)?null:"none");
  linkSel.style("display",d=>vis(byId[d.source.id||d.source])
    && vis(byId[d.target.id||d.target])?null:"none");
  updateLabels();
}

// ---- COLOR MODE & FIELD VIEW -------------------------------------------
const activeF=new Set(FIELDS.map(f=>f.k));
const fieldsSel=d3.select("#fields");
FIELDS.forEach(f=>{
  const chip=fieldsSel.append("span").attr("class","chip").attr("data-fk",f.k)
    .on("click",function(){
      const k=this.dataset.fk;
      if(activeF.has(k))activeF.delete(k);else activeF.add(k);
      d3.select(this).classed("off",!activeF.has(k));
      applyFilter();
    });
  chip.append("span").attr("class","dot").style("background",f.c);
  chip.append("span").text(f.name);
});
const activeC=new Set(COUNTRIES.map(c=>c.k));
const countriesSel=d3.select("#countries");
COUNTRIES.forEach(c=>{
  const chip=countriesSel.append("span").attr("class","chip").attr("data-ck",c.k)
    .on("click",function(){
      const k=this.dataset.ck;
      if(activeC.has(k))activeC.delete(k);else activeC.add(k);
      d3.select(this).classed("off",!activeC.has(k));
      applyFilter();
    });
  chip.append("span").attr("class","dot").style("background",c.c);
  chip.append("span").text(c.name);
});
function setColorMode(m){
  colorMode=m;
  d3.selectAll(".chip.col").classed("sel",function(){return this.dataset.col===m;});
  d3.select("#eras").style("display",m==="era"?null:"none");
  d3.select("#fields").style("display",m==="field"?null:"none");
  d3.select("#countries").style("display",m==="country"?null:"none");
  nodeSel.select("circle").transition().duration(350).attr("fill",circleFill).attr("stroke",circleStroke);
  applyFilter();
}
d3.selectAll(".chip.col").on("click",function(){ setColorMode(this.dataset.col); });

// resize
window.addEventListener("resize",()=>{
  W=stage.clientWidth;H=stage.clientHeight;svg.attr("viewBox",[0,0,W,H]);
  yScale.range([TPAD,H-BPAD]);
  if(mode==="timeline"){ nodes.forEach(n=>n.fy=yScale(n.by??1990)); drawAxis(); }
  else if(mode==="field"){
    sim.force("x",d3.forceX(d=>fieldCenter(d.fcat).x).strength(.28))
       .force("y",d3.forceY(d=>fieldCenter(d.fcat).y).strength(.28));
    drawFieldRegions();
  }
  else if(mode==="country"){
    sim.force("x",d3.forceX(d=>countryCenter(d.country).x).strength(.3))
       .force("y",d3.forceY(d=>countryCenter(d.country).y).strength(.3));
    drawCountryRegions();
  }
  else sim.force("center",d3.forceCenter(W/2,H/2));
  sim.alpha(.3).restart();
});
