import { test } from "node:test";
import assert from "node:assert/strict";
import {
    autonomieJours,
    effectifPresent,
    mortaliteCumulee,
    plateaux,
    tauxDePonte,
} from "../../lib/calculs";

test("effectif présent ne devient jamais négatif", () => {
    assert.equal(effectifPresent(1600, 40), 1560);
    assert.equal(effectifPresent(10, 50), 0);
    assert.equal(effectifPresent(100, 10, 5), 85);
});

test("mortalité cumulée : 40 morts sur 1600 = 2,5 %", () => {
    assert.equal(mortaliteCumulee(1600, 40), 2.5);
    assert.equal(mortaliteCumulee(0, 5), null);
});

test("taux de ponte : 1275 œufs / 1500 poules-jour = 85 %", () => {
    assert.equal(tauxDePonte(1275, [1500]), 85);
    assert.equal(tauxDePonte(100, [0]), null);
    // plusieurs jours : somme des effectifs
    assert.equal(tauxDePonte(200, [100, 100]), 100);
});

test("plateaux : 1260 intacts / 30 = 42 pleins", () => {
    assert.deepEqual(plateaux(1275, 15, 30), {
        pleins: 42,
        isoles: 0,
        intacts: 1260,
    });
    assert.deepEqual(plateaux(33, 0, 30), {
        pleins: 1,
        isoles: 3,
        intacts: 33,
    });
    // jamais de négatif
    assert.deepEqual(plateaux(5, 10, 30).intacts, 0);
});

test("autonomie : 1000 kg / 160 kg par jour = 6,25 jours", () => {
    assert.equal(autonomieJours(1000, 160), 6.25);
    assert.equal(autonomieJours(100, 0), null);
});
