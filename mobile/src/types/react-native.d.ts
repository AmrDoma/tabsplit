declare module "react-native" {
import type { JSX, ReactNode } from "react";

export interface ViewStyle {
  readonly flex?: number;
  readonly flexShrink?: number;
  readonly flexDirection?: "row" | "column";
  readonly flexWrap?: "wrap" | "nowrap";
  readonly justifyContent?: "flex-start" | "flex-end" | "center" | "space-between" | "space-around";
  readonly alignItems?: "flex-start" | "flex-end" | "center" | "stretch" | "baseline";
  readonly gap?: number;
  readonly padding?: number;
  readonly paddingHorizontal?: number;
  readonly paddingVertical?: number;
  readonly paddingTop?: number;
  readonly paddingBottom?: number;
  readonly paddingRight?: number;
  readonly paddingLeft?: number;
  readonly margin?: number;
  readonly marginTop?: number;
  readonly marginBottom?: number;
  readonly marginVertical?: number;
  readonly width?: number | string;
  readonly height?: number | string;
  readonly minWidth?: number;
  readonly minHeight?: number;
  readonly backgroundColor?: string;
  readonly borderRadius?: number;
  readonly borderWidth?: number;
  readonly borderBottomWidth?: number;
  readonly borderTopWidth?: number;
  readonly borderColor?: string;
  readonly borderBottomColor?: string;
  readonly borderTopColor?: string;
}

export interface TextStyle extends ViewStyle {
  readonly color?: string;
  readonly fontSize?: number;
  readonly fontWeight?: "400" | "500" | "600" | "700" | "normal" | "bold";
  readonly fontFamily?: string;
  readonly letterSpacing?: number;
  readonly lineHeight?: number;
  readonly fontVariant?: readonly ("tabular-nums")[];
}

export type StyleProp<T> = T | null | undefined | false | readonly StyleProp<T>[];

export interface ViewProps {
  readonly style?: StyleProp<ViewStyle>;
  readonly children?: ReactNode;
}

export interface TextProps {
  readonly style?: StyleProp<TextStyle>;
  readonly numberOfLines?: number;
  readonly children?: ReactNode;
}

export interface PressableProps {
  readonly onPress?: () => void;
  readonly accessibilityRole?: "button" | "tab";
  readonly accessibilityState?: { readonly selected?: boolean };
  readonly accessibilityLabel?: string;
  readonly disabled?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly children?: ReactNode;
}

export interface ScrollViewProps extends ViewProps {
  readonly horizontal?: boolean;
  readonly showsHorizontalScrollIndicator?: boolean;
  readonly contentContainerStyle?: StyleProp<ViewStyle>;
}

export interface TextInputProps {
  readonly accessibilityLabel?: string;
  readonly placeholder?: string;
  readonly placeholderTextColor?: string;
  readonly value?: string;
  readonly onChangeText?: (text: string) => void;
  readonly keyboardType?: "default" | "decimal-pad" | "numeric";
  readonly multiline?: boolean;
  readonly numberOfLines?: number;
  readonly style?: StyleProp<TextStyle>;
}

export declare function View(props: ViewProps): JSX.Element;
export declare function Text(props: TextProps): JSX.Element;
export declare function Pressable(props: PressableProps): JSX.Element;
export declare function ScrollView(props: ScrollViewProps): JSX.Element;
export declare function TextInput(props: TextInputProps): JSX.Element;

export declare const StyleSheet: {
  create<T extends Record<string, ViewStyle | TextStyle>>(styles: T): T;
};

}
