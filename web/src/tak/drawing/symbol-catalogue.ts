import { isNumericSidc, type UnitStatus, unitStatusOf, withUnitStatus } from "../items.ts";

/**
 * MIL-STD-2525D point symbols to place as markers, written the way ATAK's 2525
 * point dropper writes them: the numeric code in `__milsym`/`__milicon` and a
 * CoT type from the matching 2525C function code (CotUtils.cotTypeFromMil2525C),
 * e.g. friendly infantry 10031000001211000000 as a-f-G-U-C-I.
 *
 * The rows were generated once from the C5ISR renderer's 2525D names and its
 * 2525C→D table: land units, equipment and installations, military aircraft
 * and control points milsymbol can draw.
 */

export type Affiliation = "f" | "h" | "n" | "u";

/** The 4th digit of a 2525D code. */
export const AFFILIATIONS: Record<Affiliation, { label: string; d: string }> = {
  f: { label: "Friend", d: "3" },
  h: { label: "Hostile", d: "6" },
  n: { label: "Neutral", d: "4" },
  u: { label: "Unknown", d: "1" },
};

/** Land unit echelons, the 9th–10th digits of a 2525D code. */
export const ECHELONS = {
  none: { label: "None", d: "00" },
  team: { label: "Team/crew", d: "11" },
  squad: { label: "Squad", d: "12" },
  section: { label: "Section", d: "13" },
  platoon: { label: "Platoon", d: "14" },
  company: { label: "Company", d: "15" },
  battalion: { label: "Battalion", d: "16" },
} as const;

export type Echelon = keyof typeof ECHELONS;

export const SYMBOL_STATUSES: UnitStatus[] = ["present", "anticipated", "damaged", "destroyed"];

export type CatalogueSymbol = {
  /** 2525D symbol set and entity code, e.g. 10121100 for infantry. */
  id: string;
  /** What ATAK's CoT type has after `a-<affiliation>-`, e.g. G-U-C-I. */
  cot: string;
  name: string;
  group: string;
};

export type SymbolChoice = {
  symbol: CatalogueSymbol;
  affiliation: Affiliation;
  echelon: Echelon;
  status: UnitStatus;
  headquarters: boolean;
};

const GROUP: Record<string, string> = {
  "01": "Air",
  "10": "Land unit",
  "15": "Land equipment",
  "20": "Installation",
  "25": "Control point",
};

export const isLandUnit = (symbol: CatalogueSymbol) => symbol.id.startsWith("10");

// ATAK's own quick palette types a sniper G-U-C-I-d.
const ROWS: [id: string, cot: string, name: string][] = [
  ["01110100", "A-M-F", "Fixed Wing"],
  ["01110101", "A-M-F-O", "Fixed Wing – Medical Evacuation (MEDEVAC)"],
  ["01110102", "A-M-F-A", "Fixed Wing – Attack/Strike"],
  ["01110103", "A-M-F-B", "Fixed Wing – Bomber"],
  ["01110104", "A-M-F-F", "Fixed Wing – Fighter"],
  ["01110107", "A-M-F-C", "Fixed Wing – Cargo"],
  ["01110108", "A-M-F-J", "Fixed Wing – Electronic Combat (EC)/Jammer"],
  ["01110109", "A-M-F-K", "Fixed Wing – Tanker"],
  ["01110110", "A-M-F-P", "Fixed Wing – Patrol"],
  ["01110111", "A-M-F-R", "Fixed Wing – Reconnaissance"],
  ["01110112", "A-M-F-T", "Fixed Wing – Trainer"],
  ["01110113", "A-M-F-U", "Fixed Wing – Utility"],
  ["01110114", "A-M-F-L", "Fixed Wing – Vertical or Short Take-off and Landing (VSTOL)"],
  ["01110115", "A-M-F-D", "Fixed Wing – Airborne Command Post (ACP)"],
  ["01110116", "A-M-F-R-W", "Fixed Wing – Airborne Early Warning (AEW)"],
  ["01110117", "A-M-F-P-N", "Fixed Wing – Antisurface Warfare"],
  ["01110118", "A-M-F-S", "Fixed Wing – Antisubmarine Warfare"],
  ["01110119", "A-M-F-Y", "Fixed Wing – Communications"],
  ["01110120", "A-M-F-H", "Fixed Wing – Combat Search and Rescue (CSAR)"],
  ["01110121", "A-M-F-R-Z", "Fixed Wing – Electronic Support (ES)"],
  ["01110123", "A-M-F-P-M", "Fixed Wing – Mine Countermeasures (MCM)"],
  ["01110126", "A-M-F-M", "Fixed Wing – Special Operations Forces"],
  ["01110128", "A-M-F-R-X", "Fixed Wing – Photographic Reconnaissance"],
  ["01110200", "A-M-H", "Rotary Wing"],
  [
    "01110300",
    "A-M-F-Q",
    "Unmanned Aircraft (UA)/Unmanned Aerial Vehicle (UAV)/Unmanned Aircraft System (UAS)/Remotely Piloted Vehicle (RPV)",
  ],
  ["01110400", "A-M-H-Q", "Vertical-Takeoff UAV (VT-UAV)"],
  ["10110000", "G-U", "Command and Control"],
  ["10111000", "G-U-U-S", "Signal"],
  ["10111001", "G-U-U-S-R", "Signal – Radio"],
  ["10111002", "G-U-U-S-R-W", "Signal – Radio Relay"],
  ["10111003", "G-U-U-S-R-T", "Signal – Teletype"],
  ["10111004", "G-U-U-S-R-S", "Signal – Tactical Satellite"],
  ["10120400", "G-U-C-A-A", "Antitank/Antiarmor"],
  ["10120401", "G-U-C-A-A-A", "Antitank/Antiarmor – Armored"],
  ["10120402", "G-U-C-A-A-O", "Antitank/Antiarmor – Motorized"],
  ["10120500", "G-U-C-A", "Armor/Armored/Mechanized/Self-Propelled/Tracked"],
  [
    "10120501",
    "G-U-C-R-V-A",
    "Armor/Armored/Mechanized/Self-Propelled/Tracked – Reconnaissance/Cavalry/Scout",
  ],
  ["10120502", "G-U-C-A-T-W", "Armor/Armored/Mechanized/Self-Propelled/Tracked – Amphibious"],
  ["10120600", "G-U-C-V", "Army Aviation/Aviation Rotary Wing"],
  ["10120601", "G-U-C-R-V-O", "Army Aviation/Aviation Rotary Wing – Reconnaissance"],
  ["10120700", "G-U-C-V-C", "Aviation Composite"],
  ["10120800", "G-U-C-V-F", "Aviation Fixed Wing"],
  ["10120801", "G-U-C-V-F-R", "Aviation Fixed Wing – Reconnaissance"],
  ["10120900", "G-U-C", "Combat"],
  ["10121100", "G-U-C-I", "Infantry"],
  ["10121102", "G-U-C-I-Z", "Infantry – Armored/Mechanized/Tracked"],
  ["10121104", "G-U-C-I-M", "Infantry – Motorized"],
  ["10121105", "G-U-C-I-I", "Infantry – Infantry Fighting Vehicle"],
  ["10121300", "G-U-C-R-V", "Reconnaissance/Cavalry/Scout"],
  ["10121302", "G-U-C-R-R", "Reconnaissance/Cavalry/Scout – Marine"],
  ["10121303", "G-U-C-R-V-M", "Reconnaissance/Cavalry/Scout – Motorized"],
  ["10121500", "G-U-C-I-d", "Sniper"],
  ["10121600", "G-U-C-L", "Surveillance"],
  ["10121900", "G-U-C-V-U", "Unmanned Aerial Systems"],
  ["10130100", "G-U-C-D", "Air Defense"],
  ["10130101", "G-U-C-D-G", "Air Defense – Main Gun System"],
  ["10130102", "G-U-C-D-M", "Air Defense – Missile"],
  ["10130103", "G-U-C-D-C", "Air Defense – Air and Missile Defense"],
  ["10130200", "G-U-C-F-T-A", "Air/Land Naval Gunfire Liaison"],
  ["10130300", "G-U-C-F", "Field Artillery"],
  ["10130301", "G-U-C-F-H-E", "Field Artillery – Self-propelled"],
  ["10130302", "G-U-C-F-T-C-M", "Field Artillery – Target Acquisition"],
  ["10130400", "G-U-C-F-T-C", "Field Artillery Observer"],
  ["10130600", "G-U-C-F-O", "Meteorological"],
  ["10130700", "G-U-C-M", "Missile"],
  ["10130800", "G-U-C-F-M", "Mortar"],
  ["10130801", "G-U-C-F-M-S", "Mortar – Armored/Mechanized/Tracked"],
  ["10130802", "G-U-C-F-M-W", "Mortar – Self-Propelled Wheeled"],
  ["10130803", "G-U-C-F-M-T", "Mortar – Towed"],
  ["10130900", "G-U-C-F-S", "Survey"],
  ["10140100", "G-U-U-A", "Chemical Biological Radiological Nuclear Defense"],
  ["10140200", "G-U-U", "Combat Support (Maneuver Enhancement)"],
  ["10140300", "G-U-U-L-D", "Criminal Investigation Division"],
  ["10140700", "G-U-C-E", "Engineer"],
  ["10140701", "G-U-C-E-C-T", "Engineer – Mechanized"],
  ["10140702", "G-U-C-E-C-W", "Engineer – Motorized"],
  ["10140703", "G-U-C-E-C-R", "Engineer – Reconnaissance"],
  ["10140800", "G-U-U-E", "Explosive Ordnance Disposal (EOD)"],
  ["10141200", "G-U-U-L-M", "Military Police"],
  ["10141700", "G-U-C-S", "Security"],
  ["10141701", "G-U-C-S-G-A", "Security – Mechanized"],
  ["10141702", "G-U-C-S-G-M", "Security – Motorized"],
  ["10141900", "G-U-U-L-F", "Security Police (Air)"],
  ["10142000", "G-U-U-L-S", "Shore Patrol"],
  ["10150200", "G-U-U-M-C", "Counterintelligence"],
  ["10150400", "G-U-U-S-X", "Electronic Ranging"],
  ["10150500", "G-U-U-M-S-E", "Electronic Warfare"],
  ["10150502", "G-U-U-M-S-E-D", "Electronic Warfare – Direction Finding"],
  ["10150503", "G-U-U-M-S-E-I", "Electronic Warfare – Intercept"],
  ["10150504", "G-U-U-M-S-E-J", "Electronic Warfare – Jamming"],
  ["10150700", "G-U-U-M-Q", "Interrogation"],
  ["10150900", "G-U-U-M-J", "Joint Intelligence Center"],
  ["10151000", "G-U-U-M", "Military Intelligence"],
  ["10160100", "G-U-S-A", "Administrative"],
  ["10160200", "G-U-S-S", "All Classes of Supply"],
  ["10160300", "G-U-S-T-A", "Airport of Debarkation/Airport of Embarkation"],
  ["10160600", "G-U-S", "Combat Service Support"],
  ["10160700", "G-U-S-A-F", "Finance"],
  ["10160800", "G-U-S-A-J", "Judge Advocate General"],
  ["10160900", "G-U-S-A-L", "Labor"],
  ["10161000", "G-U-S-S-L", "Laundry/Bath"],
  ["10161100", "G-U-S-X", "Maintenance"],
  ["10161300", "G-U-S-M", "Medical"],
  ["10161400", "G-U-S-M-M", "Medical Treatment Facility"],
  ["10161500", "G-U-S-A-W", "Morale, Welfare and Recreation"],
  ["10161600", "G-U-S-A-M", "Mortuary Affairs"],
  ["10162300", "G-U-S-X-O", "Ordnance"],
  ["10162400", "G-U-S-A-S", "Personnel Services"],
  ["10162800", "G-U-S-A-P", "Public Affairs/Public Information"],
  ["10162900", "G-U-S-A-Q", "Quartermaster"],
  ["10163000", "G-U-S-T-R", "Railhead"],
  ["10163100", "G-U-S-A-R", "Religious Support"],
  ["10163200", "G-U-S-A-X", "Replacement Holding Unit"],
  ["10163300", "G-U-S-T-S", "Sea Port of Debarkation/Sea Port of Embarkation"],
  ["10163500", "G-U-S-A-P-M", "Joint Information Bureau (JIB)"],
  ["10163600", "G-U-S-T", "Transportation"],
  ["10163700", "G-U-S-S-1", "US Supply Class I"],
  ["10164000", "G-U-S-S-4", "US Supply Class IV"],
  ["10164200", "G-U-S-S-6", "US Supply Class VI"],
  ["10164300", "G-U-S-S-7", "US Supply Class VII"],
  ["10164400", "G-U-S-S-8", "US Supply Class VIII"],
  ["10164500", "G-U-S-S-9", "US Supply Class IX"],
  ["10164600", "G-U-S-S-X", "US Supply Class X"],
  ["10164800", "G-U-S-S-W-P", "Water Purification"],
  ["10164900", "G-U-S-A-P-B", "Broadcast"],
  ["10200700", "G-U-U-L-C", "Police"],
  ["15000000", "G-E", "Unspecified"],
  ["15110100", "G-E-W-R", "Rifle"],
  ["15110101", "G-E-W-R-R", "Rifle – Single Shot Rifle"],
  ["15110201", "G-E-W-R-L", "Machine Gun – Light"],
  ["15110203", "G-E-W-R-H", "Machine Gun – Heavy"],
  ["15110300", "G-E-W-Z", "Grenade Launcher"],
  ["15110301", "G-E-W-Z-L", "Grenade Launcher – Light"],
  ["15110302", "G-E-W-Z-M", "Grenade Launcher – Medium"],
  ["15110303", "G-E-W-Z-H", "Grenade Launcher – Heavy"],
  ["15110400", "G-E-X-F", "Flame Thrower"],
  ["15110500", "G-E-W-A", "Air Defense Gun"],
  ["15110501", "G-E-W-A-L", "Air Defense Gun – Light"],
  ["15110502", "G-E-W-A-M", "Air Defense Gun – Medium"],
  ["15110503", "G-E-W-A-H", "Air Defense Gun – Heavy"],
  ["15110600", "G-E-W-G", "Antitank Gun"],
  ["15110601", "G-E-W-G-L", "Antitank Gun – Light"],
  ["15110602", "G-E-W-G-M", "Antitank Gun – Medium"],
  ["15110603", "G-E-W-G-H", "Antitank Gun – Heavy"],
  ["15110700", "G-E-W-D", "Direct Fire Gun"],
  ["15110701", "G-E-W-D-L", "Direct Fire Gun – Light"],
  ["15110702", "G-E-W-D-M", "Direct Fire Gun – Medium"],
  ["15110703", "G-E-W-D-H", "Direct Fire Gun – Heavy"],
  ["15110800", "G-E-W-G-R", "Recoilless Gun"],
  ["15110900", "G-E-W-H", "Howitzer"],
  ["15110901", "G-E-W-H-L", "Howitzer – Light"],
  ["15110902", "G-E-W-H-M", "Howitzer – Medium"],
  ["15110903", "G-E-W-H-H", "Howitzer – Heavy"],
  ["15111000", "G-E-W-M", "Missile Launcher"],
  ["15111100", "G-E-W-M-A", "Air Defense Missile Launcher"],
  ["15111101", "G-E-W-M-A-S", "Air Defense Missile Launcher – Light"],
  [
    "15111102",
    "G-E-W-M-A-S-R",
    "Air Defense Missile Launcher – Light, Light Transporter-Launcher and Radar (TLAR)",
  ],
  [
    "15111103",
    "G-E-W-M-A-S-E",
    "Air Defense Missile Launcher – Light, Light Tactical Landing Approach Radar (TELAR)",
  ],
  ["15111104", "G-E-W-M-A-I", "Air Defense Missile Launcher – Medium"],
  ["15111105", "G-E-W-M-A-I-R", "Air Defense Missile Launcher – Medium, TLAR"],
  ["15111106", "G-E-W-M-A-I-E", "Air Defense Missile Launcher – Medium, TELAR"],
  ["15111107", "G-E-W-M-A-L", "Air Defense Missile Launcher – Heavy"],
  ["15111108", "G-E-W-M-A-L-R", "Air Defense Missile Launcher – Heavy, TLAR"],
  ["15111109", "G-E-W-M-A-L-E", "Air Defense Missile Launcher – Heavy, TELAR"],
  ["15111200", "G-E-W-M-T", "Antitank Missile Launcher"],
  ["15111201", "G-E-W-M-T-L", "Antitank Missile Launcher – Light"],
  ["15111202", "G-E-W-M-T-M", "Antitank Missile Launcher – Medium"],
  ["15111203", "G-E-W-M-T-H", "Antitank Missile Launcher – Heavy"],
  ["15111300", "G-E-W-M-S", "Surface-to-Surface Missile Launcher"],
  ["15111301", "G-E-W-M-S-S", "Surface-to-Surface Missile Launcher – Light"],
  ["15111302", "G-E-W-M-S-I", "Surface-to-Surface Missile Launcher – Medium"],
  ["15111303", "G-E-W-M-S-L", "Surface-to-Surface Missile Launcher – Heavy"],
  ["15111400", "G-E-W-O", "Mortar"],
  ["15111401", "G-E-W-O-L", "Mortar – Light"],
  ["15111402", "G-E-W-O-M", "Mortar – Medium"],
  ["15111403", "G-E-W-O-H", "Mortar – Heavy"],
  ["15111500", "G-E-W-S", "Single Rocket Launcher"],
  ["15111501", "G-E-W-S-L", "Single Rocket Launcher – Light"],
  ["15111502", "G-E-W-S-M", "Single Rocket Launcher – Medium"],
  ["15111503", "G-E-W-S-H", "Single Rocket Launcher – Heavy"],
  ["15111600", "G-E-W-X", "Multiple Rocket Launcher"],
  ["15111601", "G-E-W-X-L", "Multiple Rocket Launcher – Light"],
  ["15111602", "G-E-W-X-M", "Multiple Rocket Launcher – Medium"],
  ["15111603", "G-E-W-X-H", "Multiple Rocket Launcher – Heavy"],
  ["15111700", "G-E-W-T", "Antitank Rocket Launcher"],
  ["15111701", "G-E-W-T-L", "Antitank Rocket Launcher – Light"],
  ["15111702", "G-E-W-T-M", "Antitank Rocket Launcher – Medium"],
  ["15111703", "G-E-W-T-H", "Antitank Rocket Launcher – Heavy"],
  ["15120000", "G-E-V", "Vehicle"],
  ["15120100", "G-E-V-A", "Armored"],
  ["15120101", "G-E-V-A-I", "Armored – Armored Fighting Vehicle"],
  ["15120102", "G-E-V-A-C", "Armored – Armored Fighting Vehicle Command and Control"],
  ["15120103", "G-E-V-A-A", "Armored – Armored Personnel Carrier"],
  ["15120104", "G-E-V-U-A-A", "Armored – Armored Personnel Carrier Ambulance"],
  ["15120108", "G-E-V-A-A-R", "Armored – Armored Personnel Carrier, Recovery"],
  ["15120109", "G-E-V-A-S", "Armored – Combat Service Support Vehicle"],
  ["15120110", "G-E-V-A-L", "Armored – Light Wheeled Armored Vehicle"],
  ["15120200", "G-E-V-A-T", "Tank"],
  ["15120201", "G-E-V-A-T-L", "Tank – Light"],
  ["15120202", "G-E-V-A-T-M", "Tank – Medium"],
  ["15120203", "G-E-V-A-T-H", "Tank – Heavy"],
  ["15120301", "G-E-V-A-T-L-R", "Tank Recovery Vehicle – Light"],
  ["15120302", "G-E-V-A-T-M-R", "Tank Recovery Vehicle – Medium"],
  ["15120303", "G-E-V-A-T-H-R", "Tank Recovery Vehicle – Heavy"],
  ["15130000", "G-E-V-E", "Engineer Vehicle and Equipment"],
  ["15130100", "G-E-V-E-B", "Bridge"],
  ["15130800", "G-E-V-E-E", "Earthmover"],
  ["15130900", "G-E-V-E-A", "Mine Clearing Equipment"],
  ["15130901", "G-E-V-E-A-T", "Mine Clearing Equipment – Trailer Mounted"],
  ["15130902", "G-E-V-E-A-A", "Mine Clearing Equipment – Mine Clearing Equipment on Tank Chassis"],
  ["15131001", "G-E-V-E-M", "Mine Laying Equipment – Mine Laying Equipment on Utility Vehicle"],
  ["15131002", "G-E-V-E-M-V", "Mine Laying Equipment – Armored Carrier with Volcano"],
  ["15131003", "G-E-V-E-M-L", "Mine Laying Equipment – Truck Mounted with Volcano"],
  ["15131100", "G-E-V-E-D", "Dozer"],
  ["15131101", "G-E-V-E-D-A", "Dozer – Dozer, Armored"],
  ["15131200", "G-E-V-E-S", "Armored Assault"],
  ["15131300", "G-E-V-E-R", "Armored Engineer Recon Vehicle (AERV)"],
  ["15131400", "G-E-V-E-H", "Backhoe"],
  ["15131500", "G-E-V-E-C", "Construction Vehicle"],
  ["15131600", "G-E-V-E-F", "Ferry Transporter"],
  ["15140100", "G-E-V-U", "Vehicle (Generic)"],
  ["15140300", "G-E-V-U-A", "Medical Evacuation"],
  ["15140500", "G-E-V-U-B", "Bus"],
  ["15140600", "G-E-V-U-S", "Semi-Trailer and Truck"],
  ["15140601", "G-E-V-U-S-L", "Semi-Trailer and Truck – Light"],
  ["15140602", "G-E-V-U-S-M", "Semi-Trailer and Truck – Medium"],
  ["15140603", "G-E-V-U-S-H", "Semi-Trailer and Truck – Heavy"],
  ["15140700", "G-E-V-U-L", "Limited Cross Country Truck"],
  ["15140800", "G-E-V-U-X", "Cross Country Truck"],
  ["15141100", "G-E-V-U-R", "Amphibious Utility Wheeled Vehicle"],
  ["15141200", "G-E-V-U-T", "Tow Truck"],
  ["15141201", "G-E-V-U-T-L", "Tow Truck – Light"],
  ["15141202", "G-E-V-U-T-H", "Tow Truck – Heavy"],
  ["15150100", "G-E-V-T", "Locomotive"],
  ["15160000", "G-E-V-C", "Civilian Vehicle"],
  ["15160100", "G-E-V-C-A", "Automobile"],
  ["15160101", "G-E-V-C-A-L", "Automobile – Compact"],
  ["15160102", "G-E-V-C-A-M", "Automobile – Midsize"],
  ["15160103", "G-E-V-C-A-H", "Automobile – Sedan"],
  ["15160200", "G-E-V-C-O", "Open-Bed Truck"],
  ["15160201", "G-E-V-C-O-L", "Open-Bed Truck – Pickup"],
  ["15160202", "G-E-V-C-O-M", "Open-Bed Truck – Small"],
  ["15160203", "G-E-V-C-O-H", "Open-Bed Truck – Large"],
  ["15160300", "G-E-V-C-M", "Multiple Passenger Vehicle"],
  ["15160301", "G-E-V-C-M-L", "Multiple Passenger Vehicle – Van"],
  ["15160302", "G-E-V-C-M-M", "Multiple Passenger Vehicle – Small Bus"],
  ["15160303", "G-E-V-C-M-H", "Multiple Passenger Vehicle – Large Bus"],
  ["15160400", "G-E-V-C-U", "Utility Vehicle"],
  ["15160401", "G-E-V-C-U-L", "Utility Vehicle – Sport Utility Vehicle (SUV)"],
  ["15160402", "G-E-V-C-U-M", "Utility Vehicle – Small Box Truck"],
  ["15160403", "G-E-V-C-U-H", "Utility Vehicle – Large Box Truck"],
  ["15160500", "G-E-V-C-J", "Jeep Type Vehicle"],
  ["15160501", "G-E-V-C-J-L", "Jeep Type Vehicle – Small/Light"],
  ["15160502", "G-E-V-C-J-M", "Jeep Type Vehicle – Medium"],
  ["15160503", "G-E-V-C-J-H", "Jeep Type Vehicle – Large/Heavy"],
  ["15160600", "G-E-V-C-T", "Tractor Trailer Truck with Box"],
  ["15160601", "G-E-V-C-T-L", "Tractor Trailer Truck with Box – Small/Light"],
  ["15160602", "G-E-V-C-T-M", "Tractor Trailer Truck with Box – Medium"],
  ["15160603", "G-E-V-C-T-H", "Tractor Trailer Truck with Box – Large/Heavy"],
  ["15160700", "G-E-V-C-F", "Tractor Trailer Truck with Flatbed Trailer"],
  ["15160701", "G-E-V-C-F-L", "Tractor Trailer Truck with Flatbed Trailer – Small/Light"],
  ["15160702", "G-E-V-C-F-M", "Tractor Trailer Truck with Flatbed Trailer – Medium"],
  ["15160703", "G-E-V-C-F-H", "Tractor Trailer Truck with Flatbed Trailer – Large/Heavy"],
  ["15180000", "G-E-V-M", "Pack Animals"],
  ["15190000", "G-E-V-S", "Missile Support"],
  ["15190100", "G-E-V-S-T", "Transloader"],
  ["15190200", "G-E-V-S-R", "Transporter"],
  ["15190300", "G-E-V-S-C", "Crane/Loading Device"],
  ["15190400", "G-E-V-S-P", "Propellant Transporter"],
  ["15190500", "G-E-V-S-W", "Warhead Transporter"],
  ["15200400", "G-E-X-N", "CBRN Equipment"],
  ["15201000", "G-E-X-L", "Laser"],
  ["15210100", "G-E-X-M", "Land Mine"],
  ["15210200", "G-E-X-M-C", "Antipersonnel Land mine (APL)"],
  ["15210400", "G-E-X-I", "Improvised Explosives Device (IED)"],
  ["15210500", "G-E-X-M-L", "Less Than Lethal"],
  ["15220100", "G-E-S", "Sensor"],
  ["15220200", "G-E-S-E", "Sensor Emplaced"],
  ["15220300", "G-E-S-R", "Radar"],
  ["20000000", "G-I", "Installation"],
  ["20110100", "G-I-M-A", "Aircraft Production/Assembly"],
  ["20110200", "G-I-M-E", "Ammunition and Explosives Production"],
  ["20110400", "G-I-M-G", "Armament Production"],
  ["20110600", "G-I-R-N", "Chemical, Biological, Radiological and Nuclear (CBRN)"],
  ["20110700", "G-I-M-N", "Engineering Equipment Production"],
  ["20110701", "G-I-M-N-B", "Engineering Equipment Production – Bridge"],
  ["20110800", "G-I-E", "Equipment Manufacture"],
  ["20110900", "G-I-G", "Government Leadership"],
  ["20111300", "G-I-R-M", "Mine"],
  ["20111400", "G-I-M-M", "Missile and Space System Production"],
  ["20111500", "G-I-M-F", "Nuclear (Non CBRN Defense)"],
  ["20111900", "G-I-C", "Tented Camp"],
  ["20111901", "G-I-C-D", "Tented Camp – Displaced Persons/Refugee/Evacuees Camp"],
  ["20111902", "G-I-C-T", "Tented Camp – Training Camp"],
  ["20112000", "G-I-W", "Warehouse/Storage Facility"],
  ["20120000", "G-I-R", "Infrastructure"],
  ["20120500", "G-I-U-E", "Energy Facility Infrastructure"],
  ["20120501", "G-I-U-E-F", "Energy Facility Infrastructure – Electric Power"],
  ["20121200", "G-I-U-T", "Telecommunications Infrastructure"],
  ["20121306", "G-I-M-V", "Transportation Infrastructure – Maintenance Facility"],
  ["25130100", "G", "Action Point (General)"],
  ["25130200", "G", "Amnesty Point"],
  ["25130300", "G", "Checkpoint"],
  ["25130400", "G", "Center of Main Effort"],
  ["25130500", "G", "Contact Point"],
  ["25130600", "G", "Coordinating Point"],
  ["25130700", "G", "Decision Point"],
  ["25130800", "G", "Distress Call"],
  ["25130900", "G", "Entry Control Point"],
  ["25131000", "G", "Fly-To-Point"],
  ["25131001", "G", "Fly-To-Point – Sonobuoy"],
  ["25131002", "G", "Fly-To-Point – Weapon"],
  ["25131003", "G", "Fly-To-Point – Normal"],
  ["25131100", "G", "Linkup Point"],
  ["25131200", "G", "Passage Point"],
  ["25131300", "G", "Point of Interest"],
  ["25131301", "G", "Point of Interest – Launch Event"],
  ["25131400", "G", "Rally Point"],
  ["25131500", "G", "Release Point"],
  ["25131600", "G", "Start Point"],
  ["25131700", "G", "Special Point"],
  ["25131800", "G", "Waypoint"],
  ["25131900", "G", "Airfield"],
  ["25132000", "G", "Target Handover"],
  ["25132100", "G", "Key Terrain"],
  ["25160100", "G", "Observation Post/Outpost (unspecified)"],
  ["25160200", "G", "Observation Post/Outpost (specified)"],
  ["25160201", "G", "Observation Post/Outpost (specified) – Reconnaissance Outpost"],
  [
    "25160202",
    "G",
    "Observation Post/Outpost (specified) – Forward Observer/Spotter Outpost/Position",
  ],
  ["25160203", "G", "Observation Post/Outpost (specified) – CBRN Observation Outpost"],
  ["25160204", "G", "Observation Post/Outpost (specified) – Sensor Outpost/Listening Post"],
  ["25160205", "G", "Observation Post/Outpost (specified) – Combat Outpost"],
  ["25160300", "G", "Target Reference Point"],
  ["25160400", "G", "Point of Departure"],
  ["25280200", "G", "Antipersonnel Mine"],
  ["25280201", "G", "Antipersonnel Mine – Antipersonnel Mine with Directional Effects"],
  ["25280300", "G", "Antitank Mine"],
  ["25280400", "G", "Antitank Mine with Anti-handling Device"],
  ["25280500", "G", "Wide Area Antitank Mine"],
  ["25280600", "G", "Unspecified Mine"],
  ["25280700", "G", "Booby Trap"],
  ["25280800", "G", "Engineer Regulating Point"],
  ["25280900", "G", "Shelter"],
  ["25281000", "G", "Shelter Above Ground"],
  ["25281100", "G", "Below Ground Shelter"],
  ["25281200", "G", "Fort"],
  ["25281300", "G", "Chemical Event"],
  ["25281400", "G", "Biological Event"],
  ["25281500", "G", "Nuclear Event"],
  ["25281600", "G", "Nuclear Fallout Producing Event"],
  ["25281700", "G", "Radiological Event"],
  ["25281800", "G", "General Decontamination Point/Site"],
  ["25281801", "G", "General Decontamination Point/Site – Alternate"],
  ["25281802", "G", "General Decontamination Point/Site – Equipment"],
  ["25281803", "G", "General Decontamination Point/Site – Troop"],
  ["25281804", "G", "General Decontamination Point/Site – Equipment/Troop"],
  ["25281805", "G", "General Decontamination Point/Site – Operational"],
  ["25281806", "G", "General Decontamination Point/Site – Thorough"],
  ["25281807", "G", "General Decontamination Point/Site – Main Equipment"],
  ["25281808", "G", "General Decontamination Point/Site – Forward Troop"],
  ["25281809", "G", "General Decontamination Point/Site – Wounded Personnel"],
  [
    "25281901",
    "G",
    "Tetrahedrons, Dragons Teeth, and Other Similar Obstacles – Fixed and Prefabricated",
  ],
  ["25281902", "G", "Tetrahedrons, Dragons Teeth, and Other Similar Obstacles – Movable"],
  [
    "25281903",
    "G",
    "Tetrahedrons, Dragons Teeth, and Other Similar Obstacles – Movable and Prefabricated",
  ],
  ["25282001", "G", "Vertical Obstructions – Tower, Low"],
  ["25282002", "G", "Vertical Obstructions – Tower, High"],
];

export const SYMBOL_CATALOGUE: CatalogueSymbol[] = ROWS.map(([id, cot, name]) => ({
  id,
  cot,
  name,
  group: GROUP[id.slice(0, 2)] ?? "Other",
}));

const byId = new Map(SYMBOL_CATALOGUE.map((s) => [s.id, s]));

const catalogued = (id: string): CatalogueSymbol => {
  const symbol = byId.get(id);
  if (!symbol) throw new Error(`No 2525D symbol ${id} in the catalogue`);
  return symbol;
};

export type QuickSymbol = {
  label: string;
  symbol: CatalogueSymbol;
  affiliation?: Affiliation;
  headquarters?: boolean;
};

const quick = (
  label: string,
  id: string,
  preset: Pick<QuickSymbol, "affiliation" | "headquarters"> = {},
): QuickSymbol => ({ label, symbol: catalogued(id), ...preset });

/** What a drone-heavy Finnish unit places most, one click each. */
export const QUICK_SYMBOLS: QuickSymbol[] = [
  quick("Infantry", "10121100"),
  quick("Mechanized infantry", "10121102"),
  quick("Armour", "10120500"),
  quick("Recon", "10121300"),
  quick("UAV, fixed wing", "01110300"),
  quick("UAV, rotary wing", "01110400"),
  quick("UAV team", "10121900"),
  quick("Artillery", "10130300"),
  quick("Mortar", "10130800"),
  quick("Anti-tank", "10120400"),
  quick("Air defence", "10130100"),
  quick("HQ / command post", "10110000", { headquarters: true }),
  quick("Observation post", "25160100"),
  quick("Sniper", "10121500"),
  quick("Engineer", "10140700"),
  quick("Medical", "10161300"),
  quick("Supply", "10160200"),
  quick("Hostile vehicle", "15120000", { affiliation: "h" }),
  quick("Hostile position", "25160205", { affiliation: "h" }),
  quick("Hostile infantry", "10121100", { affiliation: "h" }),
];

/** Symbols with every word of the query in their name or group. */
export const searchSymbols = (query: string): CatalogueSymbol[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return SYMBOL_CATALOGUE.filter((s) => {
    const text = `${s.name} ${s.group}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
};

/** The 20-digit 2525D code ATAK writes: version 10, reality, then the choices around the entity. */
export const sidcOf = ({ symbol, affiliation, echelon, status, headquarters }: SymbolChoice) => {
  const unit = isLandUnit(symbol);
  const code = [
    "100",
    AFFILIATIONS[affiliation].d,
    symbol.id.slice(0, 2),
    "0",
    unit && headquarters ? "2" : "0",
    unit ? ECHELONS[echelon].d : "00",
    symbol.id.slice(2),
    "0000",
  ].join("");
  return withUnitStatus(code, status);
};

export const cotTypeOf = ({ symbol, affiliation }: SymbolChoice) =>
  `a-${affiliation}-${symbol.cot}`;

/** The symbol re-framed for another affiliation: a 2525D code's 4th digit, a 2525C code's 2nd letter. */
export const withAffiliation = (sidc: string, affiliation: Affiliation): string =>
  isNumericSidc(sidc)
    ? sidc.slice(0, 3) + AFFILIATIONS[affiliation].d + sidc.slice(4)
    : sidc.slice(0, 1) + affiliation.toUpperCase() + sidc.slice(2);

/** The CoT type re-framed for another affiliation, as ATAK's "Change affiliation" does: `a-u-G` → `a-h-G`. */
export const cotTypeWithAffiliation = (type: string, affiliation: Affiliation): string =>
  `a-${affiliation}${type.slice(3)}`;

const affiliationByDigit = new Map(
  Object.entries(AFFILIATIONS).map(([key, a]) => [a.d, key as Affiliation]),
);

/** What the picker would have chosen to write this 2525D code; undefined for codes outside the catalogue. */
export const choiceOf = (sidc: string): SymbolChoice | undefined => {
  if (!isNumericSidc(sidc)) return undefined;
  const symbol = byId.get(sidc.slice(4, 6) + sidc.slice(10, 16));
  if (!symbol) return undefined;
  const echelon = Object.entries(ECHELONS).find(([, e]) => e.d === sidc.slice(8, 10))?.[0];
  return {
    symbol,
    affiliation: affiliationByDigit.get(sidc[3] ?? "") ?? "u",
    echelon: isLandUnit(symbol) ? ((echelon as Echelon | undefined) ?? "none") : "none",
    status: unitStatusOf(sidc),
    headquarters: isLandUnit(symbol) && sidc[7] === "2",
  };
};

/** A marker's CoT type and 2525 code after an edit; the changes left out keep what the marker has. */
export const retyped = (
  current: { type: string; sidc: string },
  change: { picked?: SymbolChoice; affiliation?: Affiliation; status?: UnitStatus },
) => {
  let { type, sidc } = change.picked
    ? { type: cotTypeOf(change.picked), sidc: sidcOf(change.picked) }
    : current;
  if (change.affiliation) {
    type = cotTypeWithAffiliation(type, change.affiliation);
    sidc = withAffiliation(sidc, change.affiliation);
  }
  if (change.status) sidc = withUnitStatus(sidc, change.status);
  return { type, sidc };
};
