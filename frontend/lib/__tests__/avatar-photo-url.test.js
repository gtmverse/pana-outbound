import {
  avatarPhotoSrcForDisplay,
  isLinkedInCdnPhotoUrl,
} from "../avatar-photo-url";

describe("avatarPhotoSrcForDisplay", () => {
  it("rejects LinkedIn CDN photo URLs so initials show instead of a blank avatar", () => {
    const licdn =
      "https://media.licdn.com/dms/image/v2/D5603AQH/profile-displayphoto-scale_200_200/photo.jpg";
    expect(isLinkedInCdnPhotoUrl(licdn)).toBe(true);
    expect(avatarPhotoSrcForDisplay(licdn)).toBe(null);
  });

  it("keeps durable S3 photo URLs", () => {
    const s3 = "https://mathiverse.s3.us-east-1.amazonaws.com/leads/photo.jpg";
    expect(avatarPhotoSrcForDisplay(s3)).toBe(s3);
  });
});
