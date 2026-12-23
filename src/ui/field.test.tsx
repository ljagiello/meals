import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { PhotoButton } from "./field";

afterEach(cleanup);
const photo = new File(["x"], "a.jpg", { type: "image/jpeg" });
const choose = (input: HTMLInputElement) =>
  Object.defineProperty(input, "files", {
    value: [photo],
    configurable: true,
  });

test("a photo reaches the page once", () => {
  const onPhotos = vi.fn();
  render(<PhotoButton onPhotos={onPhotos}>Photo</PhotoButton>);
  const input = screen.getByLabelText<HTMLInputElement>("Photo");
  expect(onPhotos).not.toHaveBeenCalled();
  choose(input);
  fireEvent.change(input);
  expect(onPhotos).toHaveBeenCalledTimes(1);
  expect(onPhotos).toHaveBeenCalledWith([photo]);
});

test("a photo chosen before the page listens is not lost", async () => {
  const onPhotos = vi.fn();
  const button = <PhotoButton onPhotos={onPhotos}>Photo</PhotoButton>;
  const box = document.createElement("div");
  box.innerHTML = renderToString(button);
  const input = box.querySelector("input");
  if (!input) throw new Error("no input");
  choose(input);
  await act(async () => {
    hydrateRoot(box, button);
  });
  expect(onPhotos).toHaveBeenCalledExactlyOnceWith([photo]);
});
